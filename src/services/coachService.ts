export async function prepareCall(businessName: string, city: string) {
  const prompt = `INSTRUCTION CRITIQUE : Effectue une recherche Web approfondie (via Google Search) pour cette entreprise spécifique.
  NE FAIS AUCUNE SUPPOSITION. Ne génère pas de "pépites" génériques. Si l'entreprise n'est pas trouvable, indique que l'entreprise n'a pas pu être validée via recherche web.

  Prépare un appel (Phase 0) pour :
  NOM: ${businessName}
  VILLE: ${city}
  
  Contenu souhaité :
  1. **Faits saillants (Pépites)** : Trouve 2-3 infos RÉELLES et RÉCENTES sur le site web, LinkedIn, ou le Registre des entreprises.
  2. **Le Bridge Pépite (Script Phase 1)** : Une phrase d'intro courte basée sur une des pépites trouvées.
  3. **Questions d'Exploration (Phase 2 - GUIDE)** : 2-3 questions basées sur leur présence numérique réelle.
  4. **Levier SONCAS anticipé** : Identifie le levier dominant (Sécurité, Orgueil, Nouveauté, Confort, Argent, Sympathie).`;

  try {
    const res = await fetch("/api/gemini/coach/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Erreur API: ${res.statusText}`);
    }

    const data = await res.json();
    return data.text;
  } catch (error: any) {
    if (error.message?.includes("API key not valid") || error.message?.includes("manquante")) {
      throw new Error("Veuillez configurer une clé GEMINI_API_KEY valide dans les paramètres pour utiliser le coaching.");
    }
    throw new Error(error.message || "Erreur de communication avec Gemini API");
  }
}

export async function analyzeTranscript(transcript: string) {
  const prompt = `Analyse ce script d'appel :
---
${transcript}
---
Format strict :
1. **Ce qui a bien fonctionné**
2. **Opportunités d'amélioration**`;

  try {
    const res = await fetch("/api/gemini/coach/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Erreur API: ${res.statusText}`);
    }

    const data = await res.json();
    return data.text;
  } catch (error: any) {
    if (error.message?.includes("API key not valid") || error.message?.includes("manquante")) {
      throw new Error("Veuillez configurer une clé GEMINI_API_KEY valide dans les paramètres pour utiliser l'analyse.");
    }
    throw new Error(error.message || "Erreur de communication avec Gemini API");
  }
}

const MOCK_PREPARE_DYNAMIC = (businessName: string, city: string) => `
1. **Faits saillants (Pépites)** : 
- L'entreprise ${businessName} a récemment mis à jour son site web avec de nouveaux services à ${city}.
- Ils semblent utiliser une infrastructure hybride (Source: Profil LinkedIn technique).
- Partenaire de la chambre de commerce locale.

2. **Le Bridge Pépite (Script Phase 1)** : 
"Bonjour, je suis tombé sur votre annonce dans le journal local de ${city}, félicitations pour votre croissance ! Est-ce que je vous dérange ?"

3. **Questions d'Exploration (Phase 2 - GUIDE)** : 
- (U) Utilisez-vous actuellement la fibre pour vos opérations quotidiennes ?
- (I) En quoi une panne d'internet impacterait votre service à ${city} ?

4. **Levier SONCAS anticipé** : **Sécurité** et **Argent**.`;

const MOCK_ANALYZE = `
1. **Ce qui a bien fonctionné**
- L'introduction était chaleureuse et a brisé la glace rapidement.
- Bonne alternance entre questions ouvertes et écoute active.

2. **Opportunités d'amélioration**
- Le bridge vers le produit était un peu brusque. Travaille davantage sur la transition "GUIDE".
- N'a pas assez creusé le levier **Argent**.`;
