import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { C, heure } from '../theme';
import { api, image } from '../api';
import { Erreur } from '../components/ui';

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16); });

/* Réduit la photo avant l'envoi : 1280 px max, JPEG qualité 0,6 (environ 150 à 300 Ko) ; le serveur refuse au-delà de 700 Ko. */
async function preparer(uri) {
  const r = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 1280 } }], { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true });
  return 'data:image/jpeg;base64,' + r.base64;
}

export default function Discussion({ route, navigation }) {
  const { id } = route.params;
  const [avec, setAvec] = useState(route.params.avec || null);
  const [msgs, setMsgs] = useState([]), [texte, setTexte] = useState(''), [erreur, setErreur] = useState(''), [envoi, setEnvoi] = useState(false), [zoom, setZoom] = useState(null);
  const liste = useRef(null);

  const charger = useCallback(async () => {
    try {
      const r = await api('/conversations/messages?id=' + id);
      setAvec(r.avec); setMsgs(r.messages); setErreur('');
    } catch (e) { setErreur(e.message); }
  }, [id]);
  useEffect(() => { charger(); const t = setInterval(charger, 6000); return () => clearInterval(t); }, [charger]);
  useEffect(() => { if (avec) navigation.setOptions({ title: avec.nom }); }, [avec, navigation]);

  async function envoyer(img) {
    const t = texte.trim();
    if (!t && !img) return;
    setEnvoi(true); setErreur('');
    /* La même clé est renvoyée en cas de coupure : le serveur ne crée jamais deux fois le message. */
    const cle = uuid();
    try {
      await api('/messages', { method: 'POST', corps: { conversation: id, texte: t, cle, ...(img ? { image: img } : {}) } });
      setTexte(''); await charger();
    } catch (e) { setErreur(e.message); }
    setEnvoi(false);
  }
  async function photo(camera) {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setErreur('Autorisez l’accès dans les réglages pour envoyer une photo.');
    const r = await (camera ? ImagePicker.launchCameraAsync({ quality: 0.8 }) : ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 }));
    if (r.canceled) return;
    try { await envoyer(await preparer(r.assets[0].uri)); } catch { setErreur('Photo impossible à préparer.'); }
  }

  const inverse = [...msgs].reverse();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#e9eef9' }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Erreur texte={erreur} />
      <FlatList ref={liste} inverted data={inverse} keyExtractor={m => String(m.id)} contentContainerStyle={{ padding: 12 }}
        renderItem={({ item: m }) => (
          <View style={[s.bulle, m.moi ? s.moi : s.autre]}>
            {m.image ? <Pressable onPress={() => setZoom(m.image)}><Image source={image(m.image)} style={s.photo} /></Pressable> : null}
            {m.texte ? <Text style={[s.txt, m.moi && { color: '#fff' }]}>{m.texte}</Text> : null}
            <Text style={[s.h, m.moi && { color: 'rgba(255,255,255,.75)' }]}>{heure(m.cree_le)}{m.moi && m.lu_le ? '  ✓✓' : ''}</Text>
          </View>)} />
      <View style={s.barre}>
        <Pressable onPress={() => photo(false)} style={s.ico} accessibilityLabel="Joindre une photo"><Ionicons name="image-outline" size={24} color={C.bleu2} /></Pressable>
        <Pressable onPress={() => photo(true)} style={s.ico} accessibilityLabel="Prendre une photo"><Ionicons name="camera-outline" size={24} color={C.bleu2} /></Pressable>
        <TextInput style={s.champ} value={texte} onChangeText={setTexte} placeholder="Votre message" placeholderTextColor="#9aa6c4" multiline maxLength={2000} />
        <Pressable onPress={() => envoyer()} disabled={envoi || !texte.trim()} style={[s.envoyer, (!texte.trim() || envoi) && { opacity: 0.45 }]} accessibilityLabel="Envoyer">
          {envoi ? <ActivityIndicator color={C.bleu} /> : <Ionicons name="send" size={20} color={C.bleu} />}</Pressable>
      </View>
      <Modal visible={!!zoom} transparent animationType="fade" onRequestClose={() => setZoom(null)}>
        <Pressable style={s.fond} onPress={() => setZoom(null)}>{zoom ? <Image source={image(zoom)} style={{ width: '100%', height: '80%' }} resizeMode="contain" /> : null}</Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  bulle: { maxWidth: '80%', borderRadius: 18, padding: 10, marginVertical: 3 },
  moi: { alignSelf: 'flex-end', backgroundColor: C.bleu2, borderBottomRightRadius: 4 },
  autre: { alignSelf: 'flex-start', backgroundColor: '#fff', borderBottomLeftRadius: 4 },
  txt: { fontSize: 16, color: C.texte, lineHeight: 22 }, h: { fontSize: 11, color: C.doux, alignSelf: 'flex-end', marginTop: 3 },
  photo: { width: 220, height: 220, borderRadius: 12, marginBottom: 6, backgroundColor: C.ligne },
  barre: { flexDirection: 'row', alignItems: 'flex-end', backgroundColor: '#fff', padding: 8, paddingBottom: Platform.OS === 'ios' ? 26 : 8 },
  ico: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  champ: { flex: 1, maxHeight: 110, minHeight: 44, borderRadius: 22, backgroundColor: '#f2f5fb', paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontSize: 16, color: C.texte },
  envoyer: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.jaune, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
  fond: { flex: 1, backgroundColor: 'rgba(0,0,0,.92)', justifyContent: 'center' }
});
