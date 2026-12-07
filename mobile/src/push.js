import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { api } from './api';

Notifications.setNotificationHandler({
  /* Application ouverte : c'est notre bannière (logo, image) qui s'affiche, pas la bannière système, pour éviter le doublon. */
  handleNotification: async () => ({ shouldShowAlert: false, shouldShowBanner: false, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true })
});

let jetonAppareil = null;

/* Demande l'autorisation, récupère le jeton Expo et l'envoie au serveur. Sans appareil réel (simulateur), ne fait rien. */
export async function inscrirePush() {
  if (!Device.isDevice) return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('cdd', {
      name: 'CDD ASBL', importance: Notifications.AndroidImportance.HIGH, lightColor: '#0a2470', vibrationPattern: [0, 200, 100, 200]
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  jetonAppareil = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await api('/appareils', { method: 'POST', corps: { jeton: jetonAppareil, plateforme: Platform.OS } });
  return jetonAppareil;
}
export async function desinscrirePush() {
  if (jetonAppareil) await api('/appareils/supprimer', { method: 'POST', corps: { jeton: jetonAppareil } });
  jetonAppareil = null;
}
/* Ouvre l'écran voulu selon les données de la notification : { type: 'article', id } | { type: 'message', conversation } | { type: 'abonne' }. */
export function cible(donnees) {
  if (donnees?.type === 'article' && donnees.id) return ['Article', { id: Number(donnees.id) }];
  if (donnees?.type === 'message' && donnees.conversation) return ['Discussion', { id: Number(donnees.conversation) }];
  if (donnees?.type === 'abonne') return ['Notifications', {}];
  return null;
}
