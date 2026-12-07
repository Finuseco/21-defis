import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { C } from '../theme';
import { api, image } from '../api';
import { cible } from '../push';

/* Bannière affichée quand une notification arrive pendant que l'application est ouverte :
   logo CDD, titre, texte et image ; un appui ouvre l'actualité. */
export default function BanniereNotif({ ouvrir }) {
  const [n, setN] = useState(null);
  const y = useRef(new Animated.Value(-220)).current;
  const minuteur = useRef(null);

  const fermer = () => { Animated.timing(y, { toValue: -220, duration: 200, useNativeDriver: true }).start(() => setN(null)); };
  useEffect(() => {
    const abo = Notifications.addNotificationReceivedListener(r => {
      const c = r.request.content;
      setN({ titre: c.title, corps: c.body, image: c.data?.image || c.data?.richContent?.image || null, donnees: c.data });
      y.setValue(-220); Animated.spring(y, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
      clearTimeout(minuteur.current); minuteur.current = setTimeout(fermer, 7000);
    });
    return () => { abo.remove(); clearTimeout(minuteur.current); };
  }, [y]);
  if (!n) return null;
  return (
    <Animated.View style={[s.cadre, { transform: [{ translateY: y }] }]}>
      <Pressable onPress={() => { clearTimeout(minuteur.current); ouvrir(n.donnees); fermer(); }} accessibilityRole="button" accessibilityLabel={`Notification : ${n.titre}`}>
        <View style={s.ligne}>
          <Image source={require('../../assets/logo.png')} style={s.logo} />
          <View style={{ flex: 1 }}>
            <Text style={s.app}>CDD ASBL · maintenant</Text>
            <Text style={s.titre} numberOfLines={2}>{n.titre}</Text>
            {n.corps ? <Text style={s.corps} numberOfLines={2}>{n.corps}</Text> : null}
          </View>
        </View>
        {n.image ? <Image source={image(n.image)} style={s.banniere} /> : null}
      </Pressable>
    </Animated.View>
  );
}
const s = StyleSheet.create({
  cadre: { position: 'absolute', top: Platform.OS === 'ios' ? 54 : 34, left: 10, right: 10, backgroundColor: '#fff', borderRadius: 20, padding: 12, zIndex: 99, elevation: 12,
    shadowColor: '#0a2470', shadowOpacity: 0.3, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, borderTopWidth: 4, borderTopColor: C.jaune },
  ligne: { flexDirection: 'row', alignItems: 'center' },
  logo: { width: 48, height: 48, borderRadius: 12, marginRight: 12, backgroundColor: C.bleu },
  app: { color: C.doux, fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  titre: { color: C.texte, fontSize: 15.5, fontWeight: '800', marginTop: 2, lineHeight: 20 }, corps: { color: C.doux, marginTop: 2, lineHeight: 18 },
  banniere: { width: '100%', height: 150, borderRadius: 14, marginTop: 10, backgroundColor: C.ligne }
});
