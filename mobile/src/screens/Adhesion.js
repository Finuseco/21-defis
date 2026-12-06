import React, { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { LinearGradient } from 'expo-linear-gradient';
import { C, R } from '../theme';
import { api } from '../api';
import { PROVINCES, PIECES } from '../provinces';
import { useAuth } from '../auth';
import { Bouton, Case, Champ, Erreur, Selecteur } from '../components/ui';

const ETAPES = ['Ambassadeur', 'Identité', 'Pièce et photo', 'Engagement'];
const dateIso = t => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t.trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const masque = t => { const c = t.replace(/\D/g, '').slice(0, 8); return c.length > 4 ? `${c.slice(0, 2)}/${c.slice(2, 4)}/${c.slice(4)}` : c.length > 2 ? `${c.slice(0, 2)}/${c.slice(2)}` : c; };

async function prendre(camera, largeur, aspect) {
  const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error('Autorisez l’accès à la caméra ou aux photos dans les réglages du téléphone.');
  const r = await (camera ? ImagePicker.launchCameraAsync({ quality: 0.8, allowsEditing: !!aspect, aspect }) : ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8, allowsEditing: !!aspect, aspect }));
  if (r.canceled) return null;
  const p = await ImageManipulator.manipulateAsync(r.assets[0].uri, [{ resize: { width: largeur } }], { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true });
  return { uri: p.uri, data: 'data:image/jpeg;base64,' + p.base64 };
}

export default function Adhesion({ navigation, route }) {
  const { adopter } = useAuth();
  const [etape, setEtape] = useState(0), [erreur, setErreur] = useState(''), [charge, setCharge] = useState(false), [fini, setFini] = useState(null);
  const [options, setOptions] = useState(null), [branche, setBranche] = useState(null);
  const [f, setF] = useState({ ambassadeur: route?.params?.amb || '', prenom: '', nom: '', postnom: '', naissance: '', nationalite: 'Congolaise', email: '', telephone: '+243',
    province: '', region: '', ville: '', piece_type: 'carte_electeur', piece_numero: '', mot_de_passe: '', motifs: [], charte: false, serment: false, messages: true });
  const [portrait, setPortrait] = useState(null), [piece, setPiece] = useState(null);
  const maj = (k, v) => setF(x => ({ ...x, [k]: v }));
  const haut = useRef(null);

  useEffect(() => { api('/adhesion/options').then(setOptions).catch(e => setErreur(e.message)); }, []);

  async function verifierAmbassadeur() {
    if (!f.ambassadeur.trim()) return setErreur('Saisissez l’ID de l’ambassadeur qui vous accueille.');
    setCharge(true); setErreur('');
    try { setBranche(await api('/adhesion/branche?amb=' + encodeURIComponent(f.ambassadeur.trim()) + (route?.params?.r ? '&r=' + encodeURIComponent(route.params.r) : ''))); return true; }
    catch (e) { setBranche(null); setErreur(e.message); return false; } finally { setCharge(false); }
  }
  function valider(n) {
    if (n === 1) {
      if (!f.prenom.trim() || !f.nom.trim()) return 'Prénom et nom sont obligatoires.';
      if (!dateIso(f.naissance)) return 'Date de naissance au format JJ/MM/AAAA.';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) return 'Adresse e-mail invalide.';
      if (f.telephone.replace(/\D/g, '').length < 9) return 'Téléphone avec indicatif, ex. +243 81 234 5678.';
      if (!f.province || !f.region.trim()) return 'Choisissez votre province et indiquez votre région.';
    }
    if (n === 2) {
      if (f.piece_numero.trim().length < 4) return 'Numéro de pièce d’identité invalide.';
      if (!piece) return 'Ajoutez une photo de votre pièce d’identité.';
      if (!portrait) return 'Ajoutez votre photo de profil.';
    }
    return '';
  }
  async function suivant() {
    setErreur('');
    if (etape === 0) { if (!(await verifierAmbassadeur())) return; }
    else { const e = valider(etape); if (e) return setErreur(e); }
    setEtape(etape + 1); haut.current?.scrollTo?.({ y: 0, animated: false });
  }
  async function choisir(set, camera, largeur, aspect) {
    try { const p = await prendre(camera, largeur, aspect); if (p) set(p); } catch (e) { setErreur(e.message); }
  }
  async function envoyer() {
    setErreur('');
    if (f.mot_de_passe.length < 7) return setErreur('Le mot de passe doit contenir au moins 7 caractères.');
    if (!f.motifs.length) return setErreur('Choisissez au moins un motif d’adhésion.');
    if (!f.charte || !f.serment) return setErreur('Acceptez la charte, le traitement de vos données et le serment.');
    setCharge(true);
    try {
      const r = await api('/adhesion', { method: 'POST', corps: {
        prenom: f.prenom.trim(), nom: f.nom.trim(), postnom: f.postnom.trim(), date_naissance: dateIso(f.naissance), email: f.email.trim(), telephone: f.telephone.replace(/[^\d+]/g, ''),
        pays: 'RD Congo', province: f.province, region: f.region.trim(), ville: f.ville.trim(), nationalite: f.nationalite.trim(), piece_type: f.piece_type, piece_numero: f.piece_numero.trim(),
        piece_image: piece.data, portrait: portrait.data, mot_de_passe: f.mot_de_passe, ambassadeur: f.ambassadeur.trim(), ...(route?.params?.r ? { parrain: route.params.r } : {}),
        charte: true, rgpd: true, serment: true, serment_version: options.version, suivi_president: true, motifs: f.motifs, accepte_messages: f.messages } });
      setFini(r);
    } catch (e) { setErreur(e.message); }
    setCharge(false);
  }

  if (fini) return (
    <LinearGradient colors={[C.bleu, C.bleu2]} style={{ flex: 1, padding: 28, justifyContent: 'center' }}>
      <Text style={{ fontSize: 56, textAlign: 'center' }}>🎉</Text>
      <Text style={s.fTitre}>Bienvenue chez CDD ASBL</Text>
      <Text style={s.fTexte}>Votre demande d’adhésion est enregistrée.</Text>
      <View style={s.numero}><Text style={{ color: C.doux, fontSize: 13 }}>Votre numéro de membre</Text><Text style={{ color: C.bleu, fontSize: 40, fontWeight: '900' }}>{fini.numero}</Text></View>
      <Text style={s.fTexte}>Conservez-le : il sert à vous connecter. Votre adhésion sera validée par l’équipe, vous serez prévenu dans l’application.</Text>
      <Bouton titre="Entrer dans l’application" onPress={() => adopter(fini.token)} style={{ marginTop: 24 }} />
    </LinearGradient>);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.fond }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.entete}>
        <View style={{ flexDirection: 'row', marginBottom: 10 }}>
          {ETAPES.map((e, i) => <View key={e} style={[s.segment, i <= etape && { backgroundColor: C.jaune }]} />)}
        </View>
        <Text style={s.etape}>Étape {etape + 1} sur 4 · {ETAPES[etape]}</Text>
      </View>
      <ScrollView ref={haut} contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {etape === 0 ? (<>
          <Text style={s.intro}>Chaque nouveau membre est accueilli par un ambassadeur. Demandez-lui son ID ou scannez son lien d’invitation.</Text>
          <Champ label="ID de l’ambassadeur" value={f.ambassadeur} onChangeText={t => { maj('ambassadeur', t); setBranche(null); }} placeholder="Ex. 10482" autoCapitalize="characters" />
          {branche ? <View style={s.ok}><Text style={{ color: C.ok, fontWeight: '800' }}>✓ Ambassadeur trouvé</Text>
            <Text style={{ color: C.texte, marginTop: 4 }}>{[branche.titre, branche.commune, branche.territoire, branche.province].filter(Boolean).join(' · ')}</Text></View> : null}
        </>) : null}
        {etape === 1 ? (<>
          <Champ label="Prénom" value={f.prenom} onChangeText={t => maj('prenom', t)} autoComplete="given-name" />
          <Champ label="Nom" value={f.nom} onChangeText={t => maj('nom', t)} autoComplete="family-name" />
          <Champ label="Postnom (facultatif)" value={f.postnom} onChangeText={t => maj('postnom', t)} />
          <Champ label="Date de naissance" value={f.naissance} onChangeText={t => maj('naissance', masque(t))} keyboardType="number-pad" placeholder="JJ/MM/AAAA" />
          <Champ label="Nationalité" value={f.nationalite} onChangeText={t => maj('nationalite', t)} />
          <Champ label="Adresse e-mail" value={f.email} onChangeText={t => maj('email', t)} keyboardType="email-address" autoCapitalize="none" />
          <Champ label="Téléphone" value={f.telephone} onChangeText={t => maj('telephone', t)} keyboardType="phone-pad" aide="Avec l’indicatif du pays, ex. +243 81 234 5678" />
          <Selecteur label="Province" valeur={f.province} options={PROVINCES} onChange={v => maj('province', v)} />
          <Champ label="Région / territoire" value={f.region} onChangeText={t => maj('region', t)} />
          <Champ label="Ville ou commune" value={f.ville} onChangeText={t => maj('ville', t)} />
        </>) : null}
        {etape === 2 ? (<>
          <Selecteur label="Type de pièce d’identité" valeur={f.piece_type} options={PIECES} onChange={v => maj('piece_type', v)} />
          <Champ label="Numéro de la pièce" value={f.piece_numero} onChangeText={t => maj('piece_numero', t)} autoCapitalize="characters" aide="Chiffré sur nos serveurs ; seuls les 4 derniers caractères restent visibles." />
          <Text style={s.label}>Photo de la pièce d’identité</Text>
          <Pressable onPress={() => choisir(setPiece, true, 1600)} style={s.photoPiece}>{piece ? <Image source={{ uri: piece.uri }} style={{ width: '100%', height: '100%', borderRadius: R.m }} /> : <Text style={s.photoT}>📷  Photographier la pièce</Text>}</Pressable>
          <Text style={[s.label, { marginTop: 18 }]}>Votre photo de profil</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Pressable onPress={() => choisir(setPortrait, true, 512, [1, 1])} style={s.portrait}>{portrait ? <Image source={{ uri: portrait.uri }} style={{ width: 110, height: 110, borderRadius: 55 }} /> : <Text style={{ fontSize: 34 }}>🙂</Text>}</Pressable>
            <View style={{ flex: 1, marginLeft: 16 }}><Bouton titre="Prendre un selfie" onPress={() => choisir(setPortrait, true, 512, [1, 1])} /><Pressable onPress={() => choisir(setPortrait, false, 512, [1, 1])}><Text style={s.lien}>Choisir dans la galerie</Text></Pressable></View>
          </View>
        </>) : null}
        {etape === 3 ? (<>
          <Champ label="Choisissez un mot de passe" value={f.mot_de_passe} onChangeText={t => maj('mot_de_passe', t)} secureTextEntry autoCapitalize="none" aide="Au moins 7 caractères. Vous vous connecterez avec votre numéro de membre et ce mot de passe." />
          <Text style={s.label}>Pourquoi rejoignez-vous CDD ASBL ? (6 maximum)</Text>
          {(options?.motifs || []).map(m => <Case key={m.code} coche={f.motifs.includes(m.code)} onChange={() => maj('motifs', f.motifs.includes(m.code) ? f.motifs.filter(c => c !== m.code) : f.motifs.length < 6 ? [...f.motifs, m.code] : f.motifs)}>{m.libelle}</Case>)}
          <View style={s.serment}><Text style={{ color: C.bleu, fontWeight: '800', marginBottom: 6 }}>Serment d’adhésion</Text><Text style={{ color: C.texte, lineHeight: 22 }}>{options?.serment}</Text></View>
          <Case coche={f.serment} onChange={v => maj('serment', v)}>Je prête ce serment et je m’abonne au profil du président.</Case>
          <Case coche={f.charte} onChange={v => maj('charte', v)}>J’accepte la charte et le traitement de mes données personnelles.</Case>
          <Case coche={f.messages} onChange={v => maj('messages', v)}>J’accepte de recevoir les messages de CDD ASBL (SMS, e-mail).</Case>
        </>) : null}
        <Erreur texte={erreur} />
        <View style={{ flexDirection: 'row', marginTop: 8 }}>
          {etape > 0 ? <Bouton titre="Retour" secondaire onPress={() => { setErreur(''); setEtape(etape - 1); }} style={{ flex: 1, marginRight: 10, backgroundColor: C.bleu }} /> : null}
          {etape < 3 ? <Bouton titre="Continuer" onPress={suivant} charge={charge} style={{ flex: 2 }} /> : <Bouton titre="Envoyer ma demande" onPress={envoyer} charge={charge} style={{ flex: 2 }} />}
        </View>
        {etape === 0 ? <Pressable onPress={() => navigation.goBack()}><Text style={s.lien}>J’ai déjà un compte</Text></Pressable> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  entete: { backgroundColor: C.bleu, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 },
  segment: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.25)', marginRight: 6 }, etape: { color: '#fff', fontWeight: '800', fontSize: 15 },
  intro: { color: C.doux, lineHeight: 22, marginBottom: 16, fontSize: 15 }, label: { color: C.bleu, fontWeight: '700', marginBottom: 8, fontSize: 13 },
  ok: { backgroundColor: '#e7f6ef', borderRadius: R.m, padding: 14, marginBottom: 12 },
  photoPiece: { height: 180, borderRadius: R.m, borderWidth: 2, borderStyle: 'dashed', borderColor: C.bleu2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' }, photoT: { color: C.bleu2, fontWeight: '800', fontSize: 16 },
  portrait: { width: 110, height: 110, borderRadius: 55, backgroundColor: '#e8eefc', alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: C.jaune },
  lien: { color: C.bleu2, fontWeight: '700', textAlign: 'center', marginTop: 14 },
  serment: { backgroundColor: '#fff', borderRadius: R.m, padding: 16, marginVertical: 14, borderLeftWidth: 4, borderLeftColor: C.jaune },
  fTitre: { color: '#fff', fontSize: 28, fontWeight: '900', textAlign: 'center', marginTop: 10 }, fTexte: { color: 'rgba(255,255,255,.88)', textAlign: 'center', fontSize: 15, lineHeight: 22, marginVertical: 12 },
  numero: { backgroundColor: '#fff', borderRadius: 20, alignItems: 'center', padding: 20, marginTop: 6 }
});
