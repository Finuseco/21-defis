import React, { useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { C, R } from '../theme';
import { useAuth } from '../auth';
import { Bouton } from '../components/ui';
import { lienSite } from '../api';
import { Linking } from 'react-native';

export default function Connexion({ navigation }) {
  const { entrer } = useAuth();
  const [numero, setNumero] = useState('');
  const [mdp, setMdp] = useState('');
  const [voir, setVoir] = useState(false);
  const [erreur, setErreur] = useState('');
  const [charge, setCharge] = useState(false);
  const mdpRef = useRef(null);

  async function valider() {
    if (!/^\d{1,18}$/.test(numero.trim()) || !mdp) return setErreur('Saisissez votre numéro de membre (chiffres) et votre mot de passe.');
    setErreur(''); setCharge(true);
    try { await entrer(numero, mdp); }
    catch (e) { setErreur(e.message); setCharge(false); }
  }

  return (
    <LinearGradient colors={[C.bleu, C.bleu3, C.bleu2]} style={{ flex: 1 }}>
      <View style={s.bande}><View style={{ flex: 1, backgroundColor: C.ciel }} /><View style={{ flex: 1, backgroundColor: C.jaune }} /><View style={{ flex: 1, backgroundColor: C.rouge }} /></View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.contenu} keyboardShouldPersistTaps="handled">
          <Image source={require('../../assets/logo.png')} style={s.logo} resizeMode="contain" />
          <Text style={s.titre}>Bienvenue</Text>
          <Text style={s.sous}>Connectez-vous à votre espace CDD ASBL</Text>

          <View style={s.carte}>
            <Text style={s.label}>Numéro de membre</Text>
            <TextInput style={s.champ} value={numero} onChangeText={t => setNumero(t.replace(/\D/g, ''))} keyboardType="number-pad"
              placeholder="Ex. 10482" placeholderTextColor="#9aa6c4" returnKeyType="next" onSubmitEditing={() => mdpRef.current?.focus()} autoComplete="username" />
            <Text style={s.label}>Mot de passe</Text>
            <View style={s.ligne}>
              <TextInput ref={mdpRef} style={[s.champ, { flex: 1, marginBottom: 0 }]} value={mdp} onChangeText={setMdp} secureTextEntry={!voir}
                placeholder="Votre mot de passe" placeholderTextColor="#9aa6c4" returnKeyType="go" onSubmitEditing={valider} autoComplete="current-password" autoCapitalize="none" />
              <Pressable onPress={() => setVoir(!voir)} style={s.oeil} accessibilityLabel="Afficher le mot de passe"><Text style={{ color: C.bleu2, fontWeight: '700' }}>{voir ? 'Masquer' : 'Voir'}</Text></Pressable>
            </View>
            {erreur ? <Text style={s.erreur}>{erreur}</Text> : null}
            <Bouton titre="Se connecter" onPress={valider} charge={charge} style={{ marginTop: 18 }} />
            <Pressable onPress={() => Linking.openURL(lienSite('connexion.html'))}><Text style={s.lien}>Mot de passe oublié ?</Text></Pressable>
          </View>

          <Pressable onPress={() => navigation.navigate('Adhesion')}>
            <Text style={s.adh}>Pas encore membre ? <Text style={{ color: C.jaune, fontWeight: '800' }}>Adhérer à CDD ASBL</Text></Text>
          </Pressable>
          <Text style={s.pied}>CITOYENS POUR LE <Text style={{ color: C.jaune }}>DÉVELOPPEMENT DURABLE</Text></Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}
const s = StyleSheet.create({
  bande: { flexDirection: 'row', height: 6, marginTop: Platform.OS === 'ios' ? 0 : 24 },
  contenu: { padding: 24, paddingTop: 36, alignItems: 'center' },
  logo: { width: 120, height: 120 },
  titre: { color: '#fff', fontSize: 34, fontWeight: '800', marginTop: 12 },
  sous: { color: 'rgba(255,255,255,.8)', fontSize: 15, marginTop: 4, marginBottom: 24, textAlign: 'center' },
  carte: { alignSelf: 'stretch', backgroundColor: '#fff', borderRadius: 28, padding: 22, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  label: { color: C.bleu, fontWeight: '700', marginBottom: 6, fontSize: 13 },
  champ: { height: 52, borderRadius: R.m, backgroundColor: '#f2f5fb', paddingHorizontal: 16, fontSize: 16, color: C.texte, marginBottom: 14, borderWidth: 1, borderColor: C.ligne },
  ligne: { flexDirection: 'row', alignItems: 'center' },
  oeil: { paddingHorizontal: 14, height: 52, justifyContent: 'center' },
  erreur: { color: C.rouge, marginTop: 12, fontWeight: '600', lineHeight: 19 },
  lien: { color: C.bleu2, textAlign: 'center', marginTop: 16, fontWeight: '600' },
  adh: { color: '#fff', marginTop: 26, fontSize: 15 },
  pied: { color: '#fff', marginTop: 34, fontSize: 12, fontWeight: '800', letterSpacing: 1.2 }
});
