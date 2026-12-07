import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { C } from './src/theme';
import { AuthProvider, useAuth } from './src/auth';
import { api } from './src/api';
import { cible } from './src/push';
import BanniereNotif from './src/components/BanniereNotif';
import Connexion from './src/screens/Connexion';
import Accueil from './src/screens/Accueil';
import Actualites from './src/screens/Actualites';
import Article from './src/screens/Article';
import Messages from './src/screens/Messages';
import Discussion from './src/screens/Discussion';
import Recherche from './src/screens/Recherche';
import Notif from './src/screens/Notifications';
import Profil from './src/screens/Profil';
import Campagnes from './src/screens/Campagnes';
import NouvelleCampagne from './src/screens/NouvelleCampagne';
import Adhesion from './src/screens/Adhesion';

const Pile = createNativeStackNavigator(), Onglets = createBottomTabNavigator();
export const navRef = createNavigationContainerRef();
const entete = { headerStyle: { backgroundColor: C.bleu }, headerTintColor: '#fff', headerTitleStyle: { fontWeight: '800' } };

function Tabs() {
  const [non, setNon] = useState(0);
  useEffect(() => { const f = () => api('/accueil').then(r => setNon(r.compteurs.messages)).catch(() => {}); f(); const t = setInterval(f, 20000); return () => clearInterval(t); }, []);
  const icone = { Accueil: 'home', Actualites: 'newspaper', Messages: 'chatbubbles', Profil: 'person' };
  return (
    <Onglets.Navigator screenOptions={({ route }) => ({
      ...entete, tabBarActiveTintColor: C.bleu2, tabBarInactiveTintColor: '#8a95b3', tabBarLabelStyle: { fontWeight: '700', fontSize: 11 },
      tabBarIcon: ({ color, size }) => <Ionicons name={icone[route.name]} size={size} color={color} /> })}>
      <Onglets.Screen name="Accueil" component={Accueil} options={{ headerShown: false }} />
      <Onglets.Screen name="Actualites" component={Actualites} options={{ title: 'Actualités' }} />
      <Onglets.Screen name="Messages" component={Messages} options={{ tabBarBadge: non > 0 ? non : undefined, tabBarBadgeStyle: { backgroundColor: C.rouge } }} />
      <Onglets.Screen name="Profil" component={Profil} options={{ title: 'Mon profil' }} />
    </Onglets.Navigator>
  );
}

function Racine() {
  const { pret, profil } = useAuth();
  const attente = useRef(null);

  /* Touche sur une notification : ouvre l'article, la discussion… (même si l'application était fermée), et la marque comme lue. */
  const ouvrir = donnees => {
    if (donnees?.notification) api('/notifications/lues', { method: 'POST', corps: { id: Number(donnees.notification) } }).catch(() => {});
    const c = cible(donnees); if (!c) return;
    if (navRef.isReady()) navRef.navigate(c[0], c[1]); else attente.current = c;
  };
  useEffect(() => {
    Notifications.getLastNotificationResponseAsync().then(r => r && ouvrir(r.notification.request.content.data));
    const abo = Notifications.addNotificationResponseReceivedListener(r => ouvrir(r.notification.request.content.data));
    return () => abo.remove();
  }, []);

  if (!pret) return <View style={{ flex: 1, backgroundColor: C.bleu, justifyContent: 'center' }}><ActivityIndicator color={C.jaune} size="large" /></View>;
  return (
    <NavigationContainer ref={navRef} onReady={() => { if (attente.current && profil) { navRef.navigate(...attente.current); attente.current = null; } }}>
      <StatusBar style="light" />
      {profil ? <BanniereNotif ouvrir={ouvrir} /> : null}
      {profil ? (
        <Pile.Navigator screenOptions={entete}>
          <Pile.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
          <Pile.Screen name="Article" component={Article} options={{ title: '' }} />
          <Pile.Screen name="Discussion" component={Discussion} options={{ title: 'Discussion' }} />
          <Pile.Screen name="Recherche" component={Recherche} options={{ title: 'Trouver un membre' }} />
          <Pile.Screen name="Notifications" component={Notif} />
          <Pile.Screen name="Campagnes" component={Campagnes} options={{ title: 'Mes campagnes' }} />
          <Pile.Screen name="NouvelleCampagne" component={NouvelleCampagne} options={{ title: 'Nouvelle campagne' }} />
        </Pile.Navigator>
      ) : (
        <Pile.Navigator screenOptions={entete}>
          <Pile.Screen name="Connexion" component={Connexion} options={{ headerShown: false }} />
          <Pile.Screen name="Adhesion" component={Adhesion} options={{ title: 'Adhérer à CDD ASBL' }} />
        </Pile.Navigator>
      )}
    </NavigationContainer>
  );
}
export default function App() { return <AuthProvider><Racine /></AuthProvider>; }
