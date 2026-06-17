export async function generateLeads(sector: string, city: string, excludeNames: string[] = [], onlyNew: boolean = false) {
  const exclusions = (excludeNames && excludeNames.length > 0)
    ? `\n  EXCLUSIONS CRITIQUES : NE PAS PROPOSER ces entreprises : ${excludeNames.join(", ")}.`
    : "";

  const timeframe = onlyNew ? "OUVERTES DEPUIS LE 1ER JANVIER 2026 (Nouvelles entreprises)" : "RÉELLES (ex: 2024/2025/2026)";
  const locationPart = city ? `situées à ${city}, Québec` : "situées dans la province de Québec";
  const sectorPart = sector ? `dans le secteur "${sector}"` : "de secteurs variés (PME locales)";

  const prompt = `INSTRUCTION CRITIQUE : Effectue des recherches Web réelles (via Google Search) pour trouver des entreprises AUTHENTIQUES et ACTIVES.
  Ne génère AUCUN nom fictif. Si tu ne trouves pas assez de résultats réels, retourne uniquement ceux que tu as validés.

  Trouve 8 entreprises B2B ${timeframe} (ex: plombiers, électriciens, notaires, manufactures) ${locationPart}, ${sectorPart}.
  Vérifie OBLIGATOIREMENT la validité de chaque entreprise sur le Registre des entreprises du Québec (NEQ) ou en effectuant des requêtes stipulant "Nom de l'entreprise Québec NEQ" et sur LinkedIn AVANT de les proposer. Si l'entreprise n'a pas de preuve d'existence claire, ne l'inclus pas.
  
  IMPORTANT : Retourne UNIQUEMENT un tableau JSON. Les clés DOIVENT être en anglais exactement comme suit :
  [
    {
      "name": "Nom légal de l'entreprise (Vérifié)",
      "ownerName": "Nom d'un dirigeant réel (recherche LinkedIn/Registre des entreprises)",
      "address": "Adresse civique complète incluant le CODE POSTAL",
      "phoneNumber": "Numéro de téléphone réel format (450) XXX-XXXX",
      "carrier": "Fournisseur actuel probable (Bell, Vidéotron, Cogeco)",
      "spid": "Code SPID ou identifiant de fournisseur si trouvable (ou null)",
      "internetEligibilityHint": "Indice de fibre (ex: Zone Fibre Pure, Fibre Affaires, ou Vérifier)",
      "website": "URL réelle et fonctionnelle du site web",
      "city": "Ville",
      "industry": "Secteur d'activité"
    }
  ]
  
  Ne commence pas ta réponse par du texte introductif. Réponds directement par le JSON [].
  ${exclusions}`;

  try {
    const res = await fetch("/api/gemini/generate-leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Erreur API: ${res.statusText}`);
    }

    const data = await res.json();
    const text = data.text || "[]";
    
    // Find the start and end of the JSON array
    const startIdx = text.indexOf('[');
    const endIdx = text.lastIndexOf(']');
    
    if (startIdx === -1 || endIdx === -1) {
      throw new Error("Format JSON non détecté dans la réponse.");
    }
    
    const jsonString = text.substring(startIdx, endIdx + 1);
    
    return {
      leads: JSON.parse(jsonString),
      isMock: false
    };
  } catch (error: any) {
    if (error.message?.includes("API key not valid") || error.message?.includes("manquante")) {
      throw new Error("Pour obtenir de vraies entreprises via Google Search, veuillez configurer une clé GEMINI_API_KEY valide dans les paramètres (Settings).");
    }
    throw new Error(error.message || "Erreur de communication avec Gemini API");
  }
}

function getMockLeads(sector: string, city: string) {
  const cityClean = city || "Montréal";
  const sectorClean = sector || "PME";
  
  // Base de données de fallback temporaire dynamique selon la recherche
  return [
    {
      name: `${sectorClean} ${cityClean} Excellence`,
      ownerName: "Robert St-Jean",
      address: `2444 Rue Principale, ${cityClean}, QC`,
      phoneNumber: "(514) 725-5231",
      carrier: "Bell",
      spid: null,
      internetEligibilityHint: "Vérifier Fibre",
      website: "https://www.exemple.ca/",
      city: cityClean,
      industry: sectorClean
    },
    {
      name: `Les Artisans du ${sectorClean}`,
      ownerName: "François Bélanger",
      address: `6543 Rue St-Hubert, ${cityClean}, QC`,
      phoneNumber: "(514) 279-8833",
      carrier: "Vidéotron",
      spid: null,
      internetEligibilityHint: "Zone Fibre Pure",
      website: "https://www.exemple.ca/",
      city: cityClean,
      industry: sectorClean
    },
    {
      name: `${sectorClean} Pro-Tech`,
      ownerName: "Sébastien Tremblay",
      address: `1230 Avenue Royale, ${cityClean}, QC`,
      phoneNumber: "(514) 861-1234",
      carrier: "Cogeco",
      spid: null,
      internetEligibilityHint: "Fibre Affaires",
      website: "https://www.exemple.ca",
      city: cityClean,
      industry: sectorClean
    },
    {
      name: `Centre ${sectorClean} de ${cityClean}`,
      ownerName: "Léonard Gauthier",
      address: `8885 Boul. Langelier, ${cityClean}, QC`,
      phoneNumber: "(514) 323-9333",
      carrier: "Vidéotron",
      spid: null,
      internetEligibilityHint: "Zone Fibre Pure",
      website: "https://www.exemple.ca/",
      city: cityClean,
      industry: sectorClean
    }
  ];
}
