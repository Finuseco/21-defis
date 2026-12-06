import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { api, definirJeton, surSessionExpiree } from './api';
import { desinscrirePush, inscrirePush } from './push';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);
const CLE = 'cdd_jeton';

export function AuthProvider({ children }) {
  const [etat, setEtat] = useState({ pret: false, profil: null });

  const charger = useCallback(async () => {
    const p = await api('/profil');
    setEtat({ pret: true, profil: p });
    inscrirePush().catch(() => {});
    return p;
  }, []);

  const sortir = useCallback(async (appelerServeur = true) => {
    if (appelerServeur) { await desinscrirePush().catch(() => {}); await api('/deconnexion', { method: 'POST', corps: {} }).catch(() => {}); }
    definirJeton(null);
    await SecureStore.deleteItemAsync(CLE).catch(() => {});
    setEtat({ pret: true, profil: null });
  }, []);

  useEffect(() => {
    surSessionExpiree(() => sortir(false));
    (async () => {
      try {
        const t = await SecureStore.getItemAsync(CLE);
        if (!t) return setEtat({ pret: true, profil: null });
        definirJeton(t);
        await charger();
      } catch { definirJeton(null); setEtat({ pret: true, profil: null }); }
    })();
  }, [charger, sortir]);

  const entrer = useCallback(async (numero, motDePasse) => {
    const r = await api('/connexion', { method: 'POST', corps: { numero: numero.trim(), mot_de_passe: motDePasse } });
    definirJeton(r.token);
    await SecureStore.setItemAsync(CLE, r.token);
    await charger();
  }, [charger]);

  /* Après une adhésion : le serveur renvoie directement un jeton pour le nouveau compte (en attente de validation). */
  const adopter = useCallback(async jetonNouveau => {
    definirJeton(jetonNouveau);
    await SecureStore.setItemAsync(CLE, jetonNouveau);
    await charger();
  }, [charger]);

  return <Ctx.Provider value={{ ...etat, entrer, adopter, sortir, recharger: charger }}>{children}</Ctx.Provider>;
}
