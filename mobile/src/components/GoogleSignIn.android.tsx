import React, { useRef, useState } from 'react';
import { Text } from 'react-native';
import { ActionButton } from '../ui/Kit';
import type { GoogleSignInProps } from './GoogleSignIn';

export default function GoogleSignIn(props: GoogleSignInProps) {
  const [signingIn, setSigningIn] = useState(false);
  const inProgress = useRef(false);
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID?.trim();

  const signIn = async () => {
    if (props.disabled || inProgress.current || !clientId) return;
    inProgress.current = true;
    setSigningIn(true);
    props.onBusyChange?.(true);
    props.onError('');
    try {
      // Load on press so Expo Go can still use password login without this native module.
      const { GoogleSignin, statusCodes, isErrorWithCode } = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
      try {
        GoogleSignin.configure({ webClientId: clientId });
        await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        const result = await GoogleSignin.signIn();
        if (result.type === 'cancelled') return;
        if (!result.data.idToken) {
          props.onError('Không nhận được ID token từ Google. Vui lòng thử lại.');
          return;
        }
        await props.onCredential(result.data.idToken);
      } catch (error) {
        if (isErrorWithCode(error)) {
          if (error.code === statusCodes.SIGN_IN_CANCELLED || error.code === statusCodes.IN_PROGRESS) return;
          if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
            props.onError('Điện thoại cần cài đặt hoặc cập nhật Dịch vụ Google Play để đăng nhập.');
            return;
          }
          if (error.code === '10' || error.code === 'DEVELOPER_ERROR') {
            props.onError('Cấu hình Google cho bản Android chưa khớp. Cần kiểm tra package, SHA-1 của APK và Web client ID trong Google Cloud.');
            return;
          }
        }
        throw error;
      }
    } catch (error) {
      props.onError(error instanceof Error ? error.message : 'Đăng nhập Google thất bại. Vui lòng thử lại.');
    } finally {
      inProgress.current = false;
      setSigningIn(false);
      props.onBusyChange?.(false);
    }
  };

  if (!clientId) return <Text>Đăng nhập Google chưa được cấu hình trong bản Android. Cần đặt EXPO_PUBLIC_GOOGLE_CLIENT_ID và build lại APK.</Text>;
  return <ActionButton outline title={signingIn ? 'Đang đăng nhập Google…' : 'Đăng nhập bằng Google'}
    disabled={props.disabled || signingIn} onPress={signIn} />;
}
