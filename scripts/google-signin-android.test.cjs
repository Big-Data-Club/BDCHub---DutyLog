const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');
const ts = require('../mobile/node_modules/typescript');

const source = ts.transpileModule(readFileSync(resolve(__dirname, '../mobile/src/components/GoogleSignIn.android.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
}).outputText;

function button({ sdk = {}, clientId = 'web-client.apps.googleusercontent.com', disabled = false, onCredential = async () => {} } = {}) {
  const calls = [], errors = [], busy = [];
  const exports = {};
  const react = {
    createElement: (type, props) => ({ type, props }),
    useRef: value => ({ current: value }),
    useState: value => [value, () => {}],
  };
  vm.runInNewContext(source, {
    exports, process: { env: { EXPO_PUBLIC_GOOGLE_CLIENT_ID: clientId } },
    require: name => {
      if (name === 'react') return { ...react, default: react };
      if (name === 'react-native') return { Text: 'Text' };
      if (name === '../ui/Kit') return { ActionButton: 'Button' };
      if (name === '@react-native-google-signin/google-signin') return {
        GoogleSignin: {
          configure: opts => calls.push(['configure', opts.webClientId]),
          hasPlayServices: async () => { calls.push(['play-services']); return true; },
          signIn: async () => { calls.push(['sign-in']); return { type: 'success', data: { idToken: 'google-id-token' } }; },
          ...sdk,
        },
        statusCodes: { SIGN_IN_CANCELLED: 'CANCELLED', IN_PROGRESS: 'IN_PROGRESS', PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE' },
        isErrorWithCode: error => typeof error?.code === 'string',
      };
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  const element = exports.default({ disabled, onCredential, onError: msg => errors.push(msg), onBusyChange: value => busy.push(value) });
  return { press: element.props?.onPress, element, calls, errors, busy };
}

test('Android obtains an ID token for the backend Web client and forwards it', async () => {
  const credentials = [];
  const view = button({ onCredential: token => { credentials.push(token); } });
  await view.press();
  assert.deepEqual(view.calls, [['configure', 'web-client.apps.googleusercontent.com'], ['play-services'], ['sign-in']]);
  assert.deepEqual(credentials, ['google-id-token']);
  assert.deepEqual(view.busy, [true, false]);
  assert.deepEqual(view.errors, ['']);
});

test('canceling the Google picker never starts a backend login', async () => {
  const view = button({ sdk: { signIn: async () => ({ type: 'cancelled', data: null }) }, onCredential: () => assert.fail('No credential expected') });
  await view.press();
  assert.deepEqual(view.errors, ['']);
  assert.deepEqual(view.busy, [true, false]);
});

test('missing Google ID token fails before the backend exchange', async () => {
  const view = button({ sdk: { signIn: async () => ({ type: 'success', data: { idToken: null } }) }, onCredential: () => assert.fail('No credential expected') });
  await view.press();
  assert.match(view.errors.at(-1), /ID token/);
  assert.deepEqual(view.busy, [true, false]);
});

for (const [code, message] of [['10', /SHA-1/], ['PLAY_SERVICES_NOT_AVAILABLE', /Google Play/]]) {
  test(`Android explains Google SDK failure ${code} and releases the login lock`, async () => {
    let attempts = 0;
    const view = button({ sdk: { signIn: async () => { attempts++; throw { code }; } } });
    await view.press();
    await view.press();
    assert.equal(attempts, 2);
    assert.match(view.errors.at(-1), message);
    assert.deepEqual(view.busy, [true, false, true, false]);
  });
}

test('double press is ignored until the backend exchange completes', async () => {
  let complete;
  const pending = new Promise(resolve => { complete = resolve; });
  const view = button({ onCredential: () => pending });
  const first = view.press();
  await Promise.resolve();
  await Promise.resolve();
  await view.press();
  assert.equal(view.calls.filter(call => call[0] === 'sign-in').length, 1);
  assert.deepEqual(view.busy, [true]);
  complete();
  await first;
  assert.deepEqual(view.busy, [true, false]);
});

test('disabled login and absent client ID never invoke Google SDK', async () => {
  const disabled = button({ disabled: true });
  await disabled.press();
  assert.deepEqual(disabled.calls, []);
  const missing = button({ clientId: '  ' });
  assert.equal(missing.element.type, 'Text');
  assert.equal(missing.press, undefined);
  assert.deepEqual(missing.calls, []);
});
