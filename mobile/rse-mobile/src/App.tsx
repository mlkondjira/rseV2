import React, { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { colors } from './components/ui';
import { useAndroidBack } from './lib/navigation';
import { ChangePasswordScreen } from './screens/ChangePasswordScreen';
import { FeedScreen } from './screens/FeedScreen';
import { LoginScreen } from './screens/LoginScreen';
import { OtpLoginScreen } from './screens/OtpLoginScreen';

function Root() {
  const { status, session } = useAuth();
  const [useOtp, setUseOtp] = useState(false); // méthode de connexion choisie (matricule ou téléphone)

  useAndroidBack(status === 'signedOut' && useOtp, () => setUseOtp(false));

  if (status === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }
  if (status === 'signedOut') {
    return useOtp
      ? <OtpLoginScreen onBack={() => setUseOtp(false)} />
      : <LoginScreen onUseOtp={() => setUseOtp(true)} />;
  }
  if (session?.mustChangePassword) return <ChangePasswordScreen />;
  return <FeedScreen />;
}

export default function App() {
  return (
    <AuthProvider>
      <View style={styles.outerContainer}>
        <View style={styles.appContainer}>
          <Root />
        </View>
      </View>
    </AuthProvider>
  );
}

const styles = StyleSheet.create({
  outerContainer: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? '#f1f5f9' : colors.bg,
  },
  appContainer: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 680 : undefined,
    marginHorizontal: 'auto',
    backgroundColor: colors.bg,
    ...(Platform.OS === 'web'
      ? {
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.08,
          shadowRadius: 16,
        }
      : {}),
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
