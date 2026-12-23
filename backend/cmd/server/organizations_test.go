package main

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

func TestOrganizationRoutesRequireAuthorizedIdentity(t *testing.T) {
	gin.SetMode(gin.TestMode)
	secret := "dutylog-organization-route-test-secret"
	t.Setenv("JWT_SECRET", secret)
	router := newRouter(nil, nil, nil)

	signToken := func(claims jwt.MapClaims) string {
		t.Helper()
		token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
		if err != nil {
			t.Fatal(err)
		}
		return token
	}
	admin := signToken(jwt.MapClaims{"user_id": 42, "roles": []string{"ROLE_ADMIN"}})
	withoutIdentity := signToken(jwt.MapClaims{"roles": []string{"ROLE_SUPER_ADMIN"}})

	for _, tc := range []struct {
		name, method, path, token string
		status                    int
	}{
		{"anonymous memberships", "GET", "/user/organizations", "", http.StatusUnauthorized},
		{"anonymous catalog", "GET", "/organizations", "", http.StatusUnauthorized},
		{"anonymous rooms", "GET", "/orgs/1/rooms", "", http.StatusUnauthorized},
		{"anonymous sync", "POST", "/sync/organizations", "", http.StatusUnauthorized},
		{"missing identity", "GET", "/user/organizations", withoutIdentity, http.StatusUnauthorized},
		{"ordinary admin sync", "POST", "/sync/organizations", admin, http.StatusForbidden},
		{"ordinary admin system inspection", "GET", "/admin/inspection/hierarchy", admin, http.StatusForbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, "/api/v1"+tc.path, nil)
			if tc.token != "" {
				req.Header.Set("Authorization", "Bearer "+tc.token)
			}
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, req)
			if recorder.Code != tc.status {
				t.Fatalf("expected HTTP %d, got %d", tc.status, recorder.Code)
			}
		})
	}
}
