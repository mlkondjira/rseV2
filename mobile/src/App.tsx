import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { colors } from './components/ui';
import { ChangePasswordScreen } from './screens/ChangePasswordScreen';
import { FeedScreen } from './screens/FeedScreen';
import { LoginScreen } from './screens/LoginScreen';
import { OtpLoginScreen } from './screens/OtpLoginScreen';

function Root() {
  const { status, session } = useAuth();
  const [useOtp, setUseOtp] = useState(false); // méthode de connexion choisie (matricule ou téléphone)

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
  return <FeedScreen />; // remplacer par React Navigation quand d'autres écrans arriveront
}

export default function App() {
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
