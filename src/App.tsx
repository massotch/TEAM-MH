import { Search, MapPin, Phone, ExternalLink, CheckCircle2, History, Plus, X, MoreVertical, Trash2, ArrowRight, Radar, Copy, CopyCheck, Download, Navigation, Globe } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useState, useEffect } from 'react';
import { generateLeads } from './services/geminiService';
import { prepareCall, analyzeTranscript } from './services/coachService';
import { BusinessLead, LeadStatus } from './types';
import ReactMarkdown from 'react-markdown';

export default function App() {
  const [sector, setSector] = useState('');
  const [city, setCity] = useState('');
  const [exactAddress, setExactAddress] = useState('');
  const [leads, setLeads] = useState<BusinessLead[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchProgress, setSearchProgress] = useState(0);
  const [selectedLead, setSelectedLead] = useState<BusinessLead | null>(null);
  const [user, setUser] = useState<{ email: string } | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [currentFilter, setCurrentFilter] = useState<'all' | LeadStatus>('all');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [onlyExistingCustomers, setOnlyExistingCustomers] = useState(false);
  const [onlyInternetEligible, setOnlyInternetEligible] = useState(false);
  const [onlyNew, setOnlyNew] = useState(false);
  const [persistentExclusions, setPersistentExclusions] = useState<{name: string, timestamp: string}[]>([]);
  const [importStatus, setImportStatus] = useState<{message: string, count: number} | null>(null);
  const [coachingResult, setCoachingResult] = useState<string | null>(null);
  const [isCoachingLoading, setIsCoachingLoading] = useState(false);
  const [transcriptInput, setTranscriptInput] = useState('');
  const [showTranscriptModal, setShowTranscriptModal] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [showGlobalSearchDropdown, setShowGlobalSearchDropdown] = useState(false);

  const globalSearchResults = globalSearchQuery.trim().length > 1
    ? leads.filter(l => 
        l.name.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
        l.city.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
        l.industry?.toLowerCase().includes(globalSearchQuery.toLowerCase()) ||
        l.phoneNumber.replace(/\D/g, '').includes(globalSearchQuery.replace(/\D/g, ''))
      ).slice(0, 8)
    : [];

  const AUTHORIZED_USERS = [
    'joanie.chevrette@telus.com',
    'marlyne.hebert@telus.com',
    'melanie.jalbert@telus.com',
    'sebastien.paris-lortie@telus.com',
    'antoniony.francois@telus.com',
    'charlene.massoteau@telus.com',
    'clodine.portugais@telus.com',
    'jacob.begin@telus.com',
    'marie-andree.l\'allier@telus.com',
    'megane.martel@telus.com',
    'nassim.amrani@telus.com'
  ];

  const GENERATOR_ACCESS = AUTHORIZED_USERS; // For now all have access

  const canUseGenerator = user && AUTHORIZED_USERS.includes(user.email.toLowerCase());

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(id);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleLogin = async () => {
    if (!emailInput) return;
    setIsLoggingIn(true);
    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailInput })
      });
      const data = await resp.json();
      if (resp.ok) {
        setUser({ email: data.email });
        localStorage.setItem('lead_quebec_user', JSON.stringify({ email: data.email }));
      } else {
        alert(data.error || "Échec de la connexion");
      }
    } catch (error) {
      alert("Une erreur est survenue lors de la connexion");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const exportToCSV = () => {
    if (leads.length === 0) return;
    
    // Add exported business names to persistent exclusions for 90 days
    const now = new Date().toISOString();
    const newExclusions = leads.map(l => ({ name: l.name, timestamp: now }));
    setPersistentExclusions(prev => {
      const combined = [...prev, ...newExclusions];
      // Deduplicate by name
      const unique = Array.from(new Map(combined.map(item => [item.name, item])).values());
      return unique;
    });

    const headers = ['Date', 'Representant', 'Nom', 'Secteur', 'Ville', 'Adresse', 'Téléphone', 'Site Web', 'Opérateur', 'SPID', 'Préqualification', 'Statut'];
    const rows = leads.map(l => [
      new Date(l.createdAt).toLocaleDateString(),
      user?.email || 'Inconnu',
      l.name,
      l.industry,
      l.city,
      l.address,
      l.phoneNumber,
      l.website || 'N/A',
      l.carrier || 'Inconnu',
      l.spid || 'N/A',
      l.internetEligibilityHint || 'N/A',
      l.status
    ]);

    const csvContent = [
      headers.join(';'),
      ...rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(';'))
    ].join('\n');

    const blob = new Blob(["\ufeff" + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `leads_quebec_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const importCSV = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      if (!text) return;

      const lines = text.split(/\r?\n/);
      if (lines.length < 2) return;

      const now = new Date().toISOString();
      const importedExclusions: {name: string, timestamp: string}[] = [];

      // Assume the first line is header. Try to find "Nom" column.
      const headers = lines[0].split(/[;,]/).map(h => h.replace(/"/g, '').trim().toLowerCase());
      const nameIndex = headers.findIndex(h => h === 'nom' || h === 'name' || h === 'entreprise');

      if (nameIndex === -1) {
        alert("Impossible de trouver la colonne 'Nom' dans le fichier CSV.");
        return;
      }

      for (let i = 1; i < lines.length; i++) {
        const row = lines[i].split(/[;,]/);
        if (row[nameIndex]) {
          const name = row[nameIndex].replace(/"/g, '').trim();
          if (name) {
            importedExclusions.push({ name, timestamp: now });
          }
        }
      }

      if (importedExclusions.length > 0) {
        setPersistentExclusions(prev => {
          const combined = [...prev, ...importedExclusions];
          const unique = Array.from(new Map(combined.map(item => [item.name, item])).values());
          return unique;
        });
        setImportStatus({ message: "Analyse terminée", count: importedExclusions.length });
        setTimeout(() => setImportStatus(null), 5000);
      }
    };
    reader.readAsText(file);
  };

  // Persistence localisée
  useEffect(() => {
    const savedUser = localStorage.getItem('lead_quebec_user');
    if (savedUser) setUser(JSON.parse(savedUser));

    const savedExclusions = localStorage.getItem('lead_quebec_exclusions');
    if (savedExclusions) {
      try {
        const parsed = JSON.parse(savedExclusions);
        // Clean up expired exclusions (90 days)
        const ninetyDaysAgo = new Date();
        ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
        const filtered = parsed.filter((ex: any) => new Date(ex.timestamp) > ninetyDaysAgo);
        setPersistentExclusions(filtered);
      } catch (e) {
        // ignore
      }
    }

    const savedLeads = localStorage.getItem('lead_quebec_data');
    if (savedLeads) {
      try {
        setLeads(JSON.parse(savedLeads));
      } catch (e) {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem('lead_quebec_data', JSON.stringify(leads));
  }, [leads]);

  useEffect(() => {
    localStorage.setItem('lead_quebec_exclusions', JSON.stringify(persistentExclusions));
  }, [persistentExclusions]);

  const handleAuthorized = (email: string) => {
    const lowerEmail = email.toLowerCase().trim();
    if (AUTHORIZED_USERS.includes(lowerEmail)) {
      const userData = { email: lowerEmail };
      setUser(userData);
      localStorage.setItem('lead_quebec_user', JSON.stringify(userData));
    } else {
      alert("Votre adresse courriel n'est pas autorisée à accéder à cet outil. Veuillez contacter un administrateur.");
    }
  };

  const handleSearch = async () => {
    if (!sector.trim() && !city.trim() && !exactAddress.trim()) {
      alert("Veuillez entrer au moins un critère de recherche (Secteur, Ville ou Adresse).");
      return;
    }
    
    setIsLoading(true);
    setSearchProgress(10);
    
    const finalCity = city.trim() || "Province de Québec";
    const finalAddress = exactAddress.trim();
    
    if (!canUseGenerator) {
      alert("Désolé, votre compte n'a pas les permissions nécessaires pour générer de nouveaux leads.");
      setIsLoading(false);
      return;
    }

    try {
      setSearchProgress(20);
      // 90-day exclusion check
      const ninetyDaysAgo = new Date();
      ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
      
      const recentLeadNamesFromState = leads
        .filter(l => new Date(l.createdAt) > ninetyDaysAgo)
        .map(l => l.name);
      
      const persistentExclusionNames = persistentExclusions
        .filter(ex => new Date(ex.timestamp) > ninetyDaysAgo)
        .map(ex => ex.name);

      // Fetch existing businesses to avoid duplicates (limit to last 50 to keep prompt efficient)
      let excludedNames: string[] = Array.from(new Set([...recentLeadNamesFromState, ...persistentExclusionNames]));
      
      try {
        const existingResp = await fetch('/api/google/existing-businesses');
        if (existingResp.ok) {
          const data = await existingResp.json();
          const existingBusinesses = (data.businesses || []).slice(-50);
          excludedNames = Array.from(new Set([...excludedNames, ...existingBusinesses]));
        }
      } catch (err) {
        // ignore
      }

      setSearchProgress(40);
      // Build a smart search prompt
      let searchContext = "";
      if (sector) searchContext += sector;
      else searchContext += "Entreprises locales variées";
      
      if (onlyExistingCustomers) searchContext += " (déjà clients)";
      if (onlyInternetEligible) searchContext += " (fibre éligible)";
      if (onlyNew) searchContext += " (nouveaux 2026)";
      if (finalAddress) {
        searchContext += ` à ${finalAddress} (rayon 500m)`;
      }

      setSearchProgress(65);
      const finalCityForSearch = finalCity || "Québec"; // Fallback to Quebec if no city specified
      const response = await generateLeads(searchContext, finalCityForSearch, excludedNames, onlyNew);
      const generated = response.leads;
      
      if (!generated || generated.length === 0) {
        alert("Aucun résultat trouvé pour cette recherche. Essayez d'élargir vos critères ou de changer de ville.");
        setIsLoading(false);
        setSearchProgress(0);
        return;
      }

      setSearchProgress(85);
      let newLeads: BusinessLead[] = generated.map((b: any) => {
        const isAlreadyTelus = b.carrier?.toLowerCase().includes('telus');
        return {
          id: Math.random().toString(36).substr(2, 9),
          name: b.name,
          ownerName: b.ownerName || 'Inconnu',
          address: b.address,
          phoneNumber: b.phoneNumber,
          industry: b.industry || sector || 'PME',
          city: b.city || finalCity,
          status: isAlreadyTelus ? LeadStatus.CUSTOMER : LeadStatus.NEW,
          isTelusCustomer: isAlreadyTelus || null,
          isInternetAvailable: null,
          carrier: b.carrier,
          internetEligibilityHint: b.internetEligibilityHint || null,
          website: b.website || null,
          lastContactedDate: null,
          notes: '',
          createdAt: new Date().toISOString(),
        };
      });

      const initialCount = newLeads.length;
      if (onlyInternetEligible) {
        newLeads = newLeads.filter(l => 
          ['pure', 'fibre', 'vérifier', 'verifier', 'check', 'admissible', 'éligible', 'eligible'].some(term => 
            l.internetEligibilityHint?.toLowerCase().includes(term.toLowerCase())
          )
        );
        
        if (newLeads.length === 0 && initialCount > 0) {
          alert("Nous avons trouvé des entreprises, mais aucune ne semble éligible à la Pure Fibre TELUS dans cette zone spécifique. Essayez de désactiver le filtre 'Admissible Pure Fibre' pour voir tous les résultats.");
        }
      }
      
      if (newLeads.length > 0) {
        setLeads(newLeads);
      }
      
      setSearchProgress(100);
      
      setTimeout(() => {
        setSearchProgress(0);
        setIsLoading(false);
      }, 500);
    } catch (error: any) {
      alert("Une erreur est survenue lors de la recherche : " + (error.message || "Erreur inconnue"));
      setIsLoading(false);
      setSearchProgress(0);
    }
  };

  const updateLeadStatus = (id: string, status: LeadStatus) => {
    setLeads(prev => prev.map(l => l.id === id ? { ...l, status } : l));
    if (selectedLead?.id === id) {
      setSelectedLead(prev => prev ? { ...prev, status } : null);
    }
  };

  const updateLeadField = (id: string, field: keyof BusinessLead, value: any) => {
    setLeads(prev => prev.map(l => l.id === id ? { ...l, [field]: value } : l));
    if (selectedLead?.id === id) {
      setSelectedLead(prev => prev ? { ...prev, [field]: value } : null);
    }
  };

  const updateLeadNotes = (id: string, notes: string) => {
    setLeads(prev => prev.map(l => l.id === id ? { ...l, notes } : l));
  };

  const deleteLead = (id: string) => {
    setLeads(prev => prev.filter(l => l.id !== id));
    if (selectedLead?.id === id) setSelectedLead(null);
  };

  const getSalesforceUrl = (phone: string) => {
    return `https://telus.lightning.force.com/lightning/o/Lead/pipelineInspection?filterName=00B8Z00000HNub3UAD&searchQuery=${phone.replace(/\D/g, '')}`;
  };

  const getInternetEligibilityUrl = (address?: string) => {
    // Note: Link provided by user for qualification
    return `https://www.telus.com/en/shop/internet/plans`;
  };

  const getGoogleMapsUrl = (address: string) => {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  };

  const handleGoogleCoaching = async () => {
    if (!selectedLead) return;
    setIsCoachingLoading(true);
    setCoachingResult(null);
    try {
      const result = await prepareCall(selectedLead.name, selectedLead.city);
      setCoachingResult(result);
    } catch (error) {
      setCoachingResult("Désolé, une erreur est survenue lors de la préparation de l'appel.");
    } finally {
      setIsCoachingLoading(false);
    }
  };

  const handleTranscriptAnalysis = async () => {
    if (!transcriptInput) return;
    setIsCoachingLoading(true);
    try {
      const result = await analyzeTranscript(transcriptInput);
      setCoachingResult(result);
      setShowTranscriptModal(false);
    } catch (error) {
      // ignore
    } finally {
      setIsCoachingLoading(false);
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-telus-pastel-gray flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-[2.5rem] shadow-2xl p-10 border border-telus-pastel-purple/50 text-center">
          <div className="w-24 h-24 bg-telus-pastel-purple rounded-3xl flex items-center justify-center mx-auto mb-8 transform -rotate-6 transition-transform hover:rotate-0 duration-500">
            <Radar className="w-12 h-12 text-telus-purple" />
          </div>
          <h1 className="text-3xl font-black text-telus-purple mb-3">TEAM mh</h1>
          <p className="text-gray-500 mb-10 font-medium leading-relaxed">Entrez votre adresse courriel TELUS pour accéder à la plateforme.</p>
          
          <div className="space-y-4">
            <div className="relative group">
              <input 
                type="email" 
                placeholder="nom.prenom@telus.com"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleLogin()}
                className="w-full px-5 py-4 bg-gray-50 border-2 border-gray-100 rounded-2xl focus:border-telus-purple outline-none transition-all font-medium text-gray-700"
              />
            </div>
            
            <button 
              onClick={handleLogin}
              disabled={isLoggingIn || !emailInput}
              className="w-full py-4 bg-telus-purple text-white rounded-2xl font-bold hover:bg-opacity-90 active:scale-95 transition-all shadow-lg shadow-telus-purple/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
            >
              {isLoggingIn ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  Accéder <ArrowRight className="w-5 h-5" />
                </>
              )}
            </button>
          </div>
          
          <div className="mt-8 pt-6 border-t border-gray-50 text-[10px] text-gray-400 font-mono uppercase tracking-widest leading-relaxed">
            Accès réservé aux employés autorisés<br/>
            Propulsé par Gemini AI
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-telus-pastel-gray flex flex-col font-sans">
      {/* Navigation */}
      <nav className="bg-white/80 backdrop-blur-md border-b border-telus-pastel-purple sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-14">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-telus-purple rounded-xl flex items-center justify-center text-white shadow-lg shadow-telus-purple/20">
                <Search className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg font-black text-telus-purple leading-none">TEAM mh</h1>
                <p className="text-[9px] uppercase tracking-widest text-telus-green font-black mt-0.5">Générateur PME</p>
              </div>
            </div>
            
            <div className="flex flex-col gap-3 flex-1 max-w-4xl mx-8">
              <div className="flex gap-4 items-center">
                {/* Global Search Bar - Visible to everyone authorized */}
                <div className="relative flex-[0.8] z-50">
                  <div className="relative group">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5 group-focus-within:text-telus-purple transition-colors" />
                    <input 
                      type="text" 
                      placeholder="Rechercher un lead (nom, ville, tel...)" 
                      className="w-full pl-9 pr-3 py-2 bg-telus-lavender/20 border border-telus-pastel-purple rounded-xl focus:ring-2 focus:ring-telus-purple/20 focus:border-telus-purple outline-none transition-all text-[11px] font-bold"
                      value={globalSearchQuery}
                      onChange={(e) => {
                        setGlobalSearchQuery(e.target.value);
                        setShowGlobalSearchDropdown(true);
                      }}
                      onBlur={() => setTimeout(() => setShowGlobalSearchDropdown(false), 200)}
                      onFocus={() => setShowGlobalSearchDropdown(true)}
                    />
                  </div>

                  <AnimatePresence>
                    {showGlobalSearchDropdown && globalSearchResults.length > 0 && (
                      <motion.div 
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 10 }}
                        className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-2xl border border-telus-pastel-purple overflow-hidden z-50"
                      >
                        <div className="p-2 border-b border-gray-50 flex items-center justify-between">
                          <span className="text-[9px] font-bold text-gray-400 uppercase tracking-widest pl-2">Résultats directs</span>
                          <X className="w-3 h-3 text-gray-300 cursor-pointer hover:text-gray-500" onClick={() => setGlobalSearchQuery('')} />
                        </div>
                        <div className="max-h-[300px] overflow-y-auto">
                          {globalSearchResults.map((result) => (
                            <div 
                              key={result.id}
                              onClick={() => {
                                setSelectedLead(result);
                                setCoachingResult(null);
                                setGlobalSearchQuery('');
                                setShowGlobalSearchDropdown(false);
                              }}
                              className="p-3 hover:bg-telus-pastel-purple/30 cursor-pointer transition-colors flex items-center justify-between group"
                            >
                              <div className="flex flex-col">
                                <span className="text-xs font-black text-telus-purple group-hover:translate-x-1 transition-transform">{result.name}</span>
                                <span className="text-[9px] text-gray-400 font-bold uppercase">{result.city} • {result.industry}</span>
                              </div>
                              <div className="flex flex-col items-end">
                                <span className="text-[10px] font-mono text-gray-500">{result.phoneNumber}</span>
                                <div className={`w-2 h-2 rounded-full ${result.status === LeadStatus.CUSTOMER ? 'bg-telus-green' : 'bg-telus-purple'}`} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {canUseGenerator ? (
                  <>
                    <div className="w-px h-8 bg-telus-pastel-purple/50 mx-2" />

                    <div className="flex gap-2 flex-1">
                      <div className="relative flex-1 group">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5 group-focus-within:text-telus-purple transition-colors" />
                        <input 
                          type="text" 
                          placeholder="Secteur..." 
                          className="w-full pl-9 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-telus-purple/20 focus:border-telus-purple outline-none transition-all text-[11px]"
                          value={sector}
                          onChange={(e) => setSector(e.target.value)}
                          onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                        />
                      </div>
                      <div className="relative flex-1 group">
                        <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5 group-focus-within:text-telus-purple transition-colors" />
                        <input 
                          type="text" 
                          placeholder="Ville..." 
                          className="w-full pl-9 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-telus-purple/20 focus:border-telus-purple outline-none transition-all text-[11px]"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                        />
                      </div>
                      <div className="relative flex-[1.2] group">
                        <Navigation className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5 group-focus-within:text-telus-purple transition-colors" />
                        <input 
                          type="text" 
                          placeholder="Adresse précise..." 
                          className="w-full pl-9 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-telus-purple/20 focus:border-telus-purple outline-none transition-all text-[11px] font-medium"
                          value={exactAddress}
                          onChange={(e) => setExactAddress(e.target.value)}
                          onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                        />
                      </div>
                      <button 
                        onClick={handleSearch}
                        disabled={isLoading}
                        className="bg-telus-purple text-white px-4 py-1.5 rounded-lg font-bold hover:bg-opacity-90 active:scale-95 transition-all shadow-md shadow-telus-purple/20 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 whitespace-nowrap min-w-[100px] justify-center text-[11px]"
                      >
                        {isLoading ? (
                          <>
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            <span className="animate-pulse">Recherche...</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-4 h-4" />
                            Chercher
                          </>
                        )}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 text-center bg-gray-50 p-2 rounded-xl border border-dashed border-gray-200 text-gray-400 text-xs font-bold flex items-center justify-center gap-2">
                    <div className="w-2 h-2 bg-gray-300 rounded-full" />
                    Mode Consultation Uniquement (Générateur Restreint)
                  </div>
                )}
              </div>
              
              {canUseGenerator && (
                <>
                  <div className="flex items-center gap-4 px-1">
                    <button 
                      onClick={() => setOnlyExistingCustomers(!onlyExistingCustomers)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full border-2 transition-all text-[10px] font-black uppercase tracking-wider ${
                        onlyExistingCustomers 
                        ? 'bg-telus-green/10 border-telus-green text-telus-green shadow-sm shadow-telus-green/20' 
                        : 'bg-white border-gray-100 text-gray-400 hover:border-telus-green/30 hover:text-telus-green/60'
                      }`}
                    >
                      <div className={`w-3 h-3 rounded-full border-2 flex items-center justify-center transition-all ${onlyExistingCustomers ? 'bg-telus-green border-telus-green' : 'border-gray-200'}`}>
                        {onlyExistingCustomers && <CheckCircle2 className="w-2 h-2 text-white" />}
                      </div>
                      Déjà clients
                    </button>

                    <button 
                      onClick={() => setOnlyInternetEligible(!onlyInternetEligible)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full border-2 transition-all text-[10px] font-black uppercase tracking-wider ${
                        onlyInternetEligible 
                        ? 'bg-telus-purple/10 border-telus-purple text-telus-purple shadow-sm shadow-telus-purple/20' 
                        : 'bg-white border-gray-100 text-gray-400 hover:border-telus-purple/30 hover:text-telus-purple/60'
                      }`}
                    >
                      <div className={`w-3 h-3 rounded-full border-2 flex items-center justify-center transition-all ${onlyInternetEligible ? 'bg-telus-purple border-telus-purple' : 'border-gray-200'}`}>
                        {onlyInternetEligible && <CheckCircle2 className="w-2 h-2 text-white" />}
                      </div>
                      Admissible Pure Fibre
                    </button>

                    <button 
                      onClick={() => setOnlyNew(!onlyNew)}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full border-2 transition-all text-[10px] font-black uppercase tracking-wider ${
                        onlyNew 
                        ? 'bg-telus-green/10 border-telus-green text-telus-green shadow-sm shadow-telus-green/20' 
                        : 'bg-white border-gray-100 text-gray-400 hover:border-telus-green/30 hover:text-telus-green/60'
                      }`}
                    >
                      <div className={`w-3 h-3 rounded-full border-2 flex items-center justify-center transition-all ${onlyNew ? 'bg-telus-green border-telus-green' : 'border-gray-200'}`}>
                        {onlyNew && <CheckCircle2 className="w-2 h-2 text-white" />}
                      </div>
                      Nouveaux 2026
                    </button>
                  </div>
                  
                  <AnimatePresence>
                    {isLoading && (
                      <motion.div 
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden mt-1"
                      >
                        <motion.div 
                          className="h-full bg-telus-purple"
                          initial={{ width: "0%" }}
                          animate={{ width: `${searchProgress}%` }}
                          transition={{ duration: 0.5 }}
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              )}
            </div>

            <div className="flex items-center gap-4">
              <div className="flex flex-col items-end">
                <span className="text-[10px] font-black flex items-center gap-1.5 text-telus-green">
                  <div className="w-1.5 h-1.5 bg-telus-green rounded-full animate-pulse" />
                  DONNÉES EN DIRECT
                </span>
                <span className="text-[9px] text-gray-400 font-bold uppercase tracking-tighter">Telus Business QC</span>
              </div>
            </div>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex-1 w-full">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          {[
            { id: 'all', label: 'Total Leads', count: leads.length, bg: 'bg-white', text: 'text-telus-purple', activeBg: 'border-telus-purple ring-4 ring-telus-pastel-purple', icon: Search },
            { id: LeadStatus.NEW, label: 'Nouveaux', count: leads.filter(l => l.status === LeadStatus.NEW).length, bg: 'bg-telus-pastel-purple', text: 'text-telus-purple', activeBg: 'ring-4 ring-telus-lavender border-telus-purple', icon: Plus },
            { id: LeadStatus.CUSTOMER, label: 'Déjà Telus', count: leads.filter(l => l.status === LeadStatus.CUSTOMER).length, bg: 'bg-telus-pastel-green', text: 'text-telus-green', activeBg: 'ring-4 ring-telus-green/10 border-telus-green', icon: CheckCircle2 },
          ].map((stat, i) => (
            <motion.div 
              key={i}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              onClick={() => setCurrentFilter(stat.id as any)}
              className={`${stat.bg} p-6 rounded-2xl border cursor-pointer flex items-center justify-between group hover:shadow-md transition-all ${
                currentFilter === stat.id ? stat.activeBg : 'border-white/50 shadow-sm'
              }`}
            >
              <div className="flex-1">
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest mb-0.5">{stat.label}</p>
                <p className={`text-2xl font-black ${stat.text}`}>{stat.count}</p>
              </div>
              <stat.icon className={`w-6 h-6 ${stat.text} ${currentFilter === stat.id ? 'opacity-60' : 'opacity-20'} group-hover:opacity-40 transition-opacity flex-shrink-0`} />
            </motion.div>
          ))}
        </div>

        <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <h2 className="text-lg font-bold text-gray-900">Leads Générés</h2>
                    <AnimatePresence>
                      {importStatus && (
                        <motion.div 
                          initial={{ opacity: 0, scale: 0.9, y: 10 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.9, y: 10 }}
                          className="flex items-center gap-2 px-3 py-1.5 bg-telus-green text-white rounded-xl text-[10px] font-black shadow-lg shadow-telus-green/20 border border-white/20"
                        >
                          <div className="w-4 h-4 bg-white/20 rounded-full flex items-center justify-center">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                          </div>
                          <span className="leading-none">{importStatus.message}</span>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 px-3 py-1.5 bg-white border border-gray-200 text-gray-700 rounded-lg font-bold text-xs shadow-sm hover:shadow-md hover:border-telus-purple/30 transition-all cursor-pointer group">
              <Plus className="w-3.5 h-3.5 text-telus-purple group-hover:scale-110 transition-transform" />
              Importer CSV
              <input 
                type="file" 
                accept=".csv" 
                className="hidden" 
                onChange={(e) => e.target.files?.[0] && importCSV(e.target.files[0])}
              />
            </label>
            <button 
              onClick={exportToCSV}
              disabled={leads.length === 0}
              className="flex items-center gap-2 px-3 py-1.5 bg-white border border-gray-200 text-gray-700 rounded-lg font-bold text-xs shadow-sm hover:shadow-md hover:border-telus-purple/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed group"
            >
              <Download className="w-3.5 h-3.5 text-telus-purple group-hover:scale-110 transition-transform" />
              Exporter CSV
            </button>
          </div>
        </div>

        <div className="bg-white rounded-[2.5rem] shadow-2xl shadow-telus-purple/5 border border-telus-pastel-purple/50 overflow-hidden min-h-[500px]">
          <div className="hidden md:grid md:grid-cols-[0.8fr_1.5fr_1.5fr_1.2fr_1.2fr_0.8fr] px-8 py-3 border-b border-telus-pastel-purple bg-telus-pastel-gray/30 font-mono text-[9px] uppercase tracking-[0.1em] font-black text-gray-400">
            <div>Statut</div>
            <div>Nom du responsable</div>
            <div>Entreprise / Secteur</div>
            <div>Contact</div>
            <div>Préqualification internet</div>
            <div className="text-right">Action</div>
          </div>

          <div className="divide-y divide-telus-pastel-purple/30">
            <AnimatePresence mode="popLayout" initial={false}>
              {leads.length === 0 ? (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="py-32 flex flex-col items-center justify-center text-gray-300"
                >
                  <div className="w-24 h-24 bg-telus-pastel-purple rounded-full flex items-center justify-center mb-8">
                    <Radar className="w-12 h-12 text-telus-purple opacity-30" />
                  </div>
                  <h3 className="text-2xl font-black text-telus-purple opacity-40 mb-3">Prêt à Générer?</h3>
                  <p className="max-w-xs text-center text-sm font-medium text-gray-400">Entrez un secteur et une ville pour trouver des entreprises québécoises à fort potentiel.</p>
                </motion.div>
              ) : (
                leads
                  .filter(l => {
                    const statusMatch = currentFilter === 'all' || l.status === currentFilter;
                    const internetMatch = !onlyInternetEligible || ['pure', 'fibre', 'vérifier', 'verifier', 'check'].some(term => l.internetEligibilityHint?.toLowerCase().includes(term.toLowerCase()));
                    const existingMatch = !onlyExistingCustomers || l.status === LeadStatus.CUSTOMER;
                    return statusMatch && internetMatch && existingMatch;
                  })
                  .map((lead) => (
                  <motion.div 
                    key={lead.id}
                    layout
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, x: 20 }}
                    onClick={() => {
                      setSelectedLead(lead);
                      setCoachingResult(null);
                    }}
                    className="grid grid-cols-1 md:grid-cols-[0.8fr_1.5fr_1.5fr_1.2fr_1.2fr_0.8fr] px-8 py-6 items-center hover:bg-telus-pastel-purple/50 cursor-pointer transition-all group gap-4 md:gap-0"
                  >
                    <div>
                      <span className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-tight shadow-sm ${
                        lead.status === LeadStatus.NEW ? 'bg-telus-lavender text-telus-purple' :
                        lead.status === LeadStatus.CUSTOMER ? 'bg-telus-pastel-green text-telus-green' :
                        'bg-gray-100 text-gray-700'
                      }`}>
                        {lead.status === LeadStatus.NEW ? 'Nouveau' : 
                         lead.status === LeadStatus.CUSTOMER ? 'Déjà Client' : 'Clos'}
                      </span>
                    </div>
                    {/* Responsable */}
                    <div className="pr-4 py-1 flex flex-col justify-center">
                      <div className="flex items-center gap-1 group/copy-owner">
                        <div className="text-xs font-bold text-gray-700 truncate max-w-[120px]">
                          {lead.ownerName || 'Inconnu'}
                        </div>
                        <button 
                          onClick={(e) => { e.stopPropagation(); handleCopy(lead.ownerName || 'Inconnu', `${lead.id}-owner`); }}
                          className={`p-1 rounded-md transition-all ${copiedField === `${lead.id}-owner` ? 'bg-telus-green/10 text-telus-green' : 'opacity-0 group-hover/copy-owner:opacity-100 hover:bg-gray-100 text-gray-300'}`}
                        >
                          {copiedField === `${lead.id}-owner` ? <CopyCheck className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                        </button>
                      </div>
                    </div>
                    {/* Entreprise / Secteur */}
                    <div className="pr-4 py-1 flex flex-col justify-center">
                      <div className="flex items-center gap-1.5 group/copy-name">
                        <div className="text-[13px] font-black text-telus-purple group-hover:text-telus-purple transition-colors truncate max-w-[200px]">
                          {lead.name}
                        </div>
                        {onlyNew && (
                          <span className="text-[8px] font-black bg-telus-green/10 text-telus-green px-1 rounded uppercase flex-shrink-0">
                            NEUF
                          </span>
                        )}
                        <button 
                          onClick={(e) => { e.stopPropagation(); handleCopy(lead.name, `${lead.id}-name`); }}
                          className={`p-1.5 rounded-lg transition-all ${copiedField === `${lead.id}-name` ? 'bg-telus-purple/10 text-telus-purple' : 'hover:bg-gray-100 text-gray-300'}`}
                        >
                          {copiedField === `${lead.id}-name` ? <CopyCheck className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <div className="text-[10px] text-gray-400 font-bold uppercase tracking-wider line-clamp-1">
                          {lead.industry} • {lead.city}
                        </div>
                        <div className="flex items-center gap-2 group/addr">
                          <div className="text-[10px] text-gray-500 line-clamp-1 flex items-center gap-1">
                            <MapPin className="w-2.5 h-2.5 text-gray-400" />
                            {lead.address}
                          </div>
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleCopy(lead.address, `${lead.id}-addr`); }}
                            className={`p-1 rounded-md transition-all ${copiedField === `${lead.id}-addr` ? 'bg-telus-purple/10 text-telus-purple' : 'hover:bg-gray-100 text-gray-300'}`}
                            title="Copier l'adresse"
                          >
                            {copiedField === `${lead.id}-addr` ? <CopyCheck className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>
                        {lead.website && (
                          <a 
                            href={lead.website.startsWith('http') ? lead.website : `https://${lead.website}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="text-[10px] text-telus-purple hover:underline flex items-center gap-1 group/web"
                          >
                            <ExternalLink className="w-2.5 h-2.5" />
                            {lead.website.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}
                          </a>
                        )}
                      </div>
                    </div>
                    {/* Contact */}
                    <div>
                      <div className="group/copy-phone flex items-center gap-2">
                        <div className="font-mono text-xs flex items-center gap-1.5 text-gray-600 font-bold">
                          <Phone className="w-3 h-3 text-telus-purple" />
                          {lead.phoneNumber}
                        </div>
                        <button 
                          onClick={(e) => { e.stopPropagation(); handleCopy(lead.phoneNumber, `${lead.id}-phone`); }}
                          className={`p-1.5 rounded-lg transition-all ${copiedField === `${lead.id}-phone` ? 'bg-telus-green/10 text-telus-green' : 'hover:bg-gray-100 text-gray-300'}`}
                        >
                          {copiedField === `${lead.id}-phone` ? <CopyCheck className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      {lead.carrier && (
                        <div className={`text-[9px] font-black uppercase tracking-widest mt-1 inline-block px-1.5 py-0.5 rounded ${
                          lead.carrier.toLowerCase().includes('telus') ? 'bg-telus-green/10 text-telus-green' : 'bg-gray-100 text-gray-400'
                        }`}>
                          {lead.carrier}
                        </div>
                      )}
                      {lead.spid && (
                        <div className="text-[9px] font-black uppercase tracking-widest mt-1 ml-1 inline-block px-1.5 py-0.5 bg-telus-lavender/30 text-telus-purple rounded">
                          SPID: {lead.spid}
                        </div>
                      )}
                    </div>
                    {/* Préqualification internet */}
                    <div>
                      <div className="flex flex-col gap-1">
                        <div className={`text-xs font-black uppercase tracking-tighter ${
                          lead.internetEligibilityHint && /non (qualifiable|éligible|eligible)/i.test(lead.internetEligibilityHint) ? 'text-red-500' : 
                          lead.internetEligibilityHint && /(pure|fibre)/i.test(lead.internetEligibilityHint) ? 'text-telus-purple' : 'text-gray-600'
                        }`}>
                          {lead.internetEligibilityHint && /(pure|fibre)/i.test(lead.internetEligibilityHint) ? 'PURE FIBRE' : 
                           lead.internetEligibilityHint && /non (qualifiable|éligible|eligible)/i.test(lead.internetEligibilityHint) ? 'NON ÉLIGIBLE' : 
                           lead.internetEligibilityHint || 'À VÉRIFIER'}
                        </div>
                        <a 
                          href={getInternetEligibilityUrl(lead.address)}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="text-[9px] text-gray-400 hover:text-telus-purple flex items-center gap-1 transition-colors italic"
                        >
                          <ExternalLink className="w-2.5 h-2.5" />
                          Verifier Fibre
                        </a>
                      </div>
                    </div>
                    {/* Action */}
                    <div className="flex justify-end gap-1">
                      <button 
                        onClick={(e) => { e.stopPropagation(); deleteLead(lead.id); }}
                        className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <button className="p-2 text-gray-400 hover:text-telus-purple hover:bg-white rounded-lg shadow-sm border border-transparent hover:border-gray-100 transition-all">
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </motion.div>
                ))
              )}
            </AnimatePresence>
          </div>
        </div>
      </main>

      {/* Detail Overlay - Full Page Immersive Modal */}
      <AnimatePresence>
        {selectedLead && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedLead(null)}
              className="fixed inset-0 bg-black/60 backdrop-blur-md z-[70]"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="fixed inset-0 sm:inset-6 md:inset-12 z-[80] flex"
            >
              <div className="w-full max-w-7xl mx-auto bg-white rounded-[3.5rem] shadow-2xl overflow-hidden flex flex-col relative border border-white/20">
                {/* Header Section */}
                <div className="px-12 py-10 border-b border-gray-100 flex items-center justify-between bg-white shrink-0 relative z-10">
                  <div className="flex items-center gap-8">
                    <div className="w-20 h-20 bg-telus-pastel-purple rounded-[2rem] flex items-center justify-center shadow-inner">
                      <CheckCircle2 className="w-10 h-10 text-telus-purple" />
                    </div>
                    <div>
                      <div className="flex items-center gap-3 mb-2">
                        <span className="text-[10px] font-black text-telus-green bg-telus-pastel-green px-3 py-1 rounded-full uppercase tracking-widest">{selectedLead.industry}</span>
                        <div className="flex items-center gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                          <MapPin className="w-4 h-4" />
                          {selectedLead.city}
                        </div>
                      </div>
                      <h2 className="text-4xl font-black text-telus-purple leading-tight tracking-tight">{selectedLead.name}</h2>
                      <div className="mt-2 flex items-center gap-4">
                         <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">Responsable: <span className="text-telus-purple font-black ml-1">{selectedLead.ownerName || 'Inconnu'}</span></span>
                      </div>
                    </div>
                  </div>
                  <button 
                    onClick={() => setSelectedLead(null)}
                    className="p-4 hover:bg-gray-100 rounded-3xl transition-all text-gray-400 hover:text-telus-purple group flex items-center gap-3"
                  >
                    <span className="text-xs font-black uppercase tracking-widest group-hover:text-telus-purple">Fermer la fiche</span>
                    <X className="w-8 h-8 group-hover:rotate-90 transition-transform" />
                  </button>
                </div>

                {/* Content Area */}
                <div className="flex-1 overflow-y-auto custom-scrollbar p-12 sm:p-16">
                  <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr] gap-16 lg:gap-24">
                    
                    {/* Left Column: IA & Coaching */}
                    <div className="space-y-16">
                      <section>
                        <h3 className="text-[11px] font-black text-telus-purple/40 uppercase tracking-[0.3em] mb-8 border-l-4 border-telus-lavender pl-6">Vérifications Réseau & CRM</h3>
                        <div className="grid grid-cols-1 gap-5">
                          <a 
                            href={getSalesforceUrl(selectedLead.phoneNumber)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group flex items-center justify-between p-8 bg-orange-50/50 border-2 border-orange-100/50 rounded-[2.5rem] hover:bg-orange-50 transition-all hover:scale-[1.02] active:scale-[0.98] shadow-sm"
                          >
                            <div className="flex items-center gap-8">
                              <div className="w-16 h-16 bg-white rounded-3xl flex items-center justify-center text-orange-500 shadow-sm group-hover:shadow-md transition-all">
                                <History className="w-8 h-8" />
                              </div>
                              <div>
                                <p className="font-black text-orange-600 text-2xl mb-1">Pipeline Salesforce</p>
                                <p className="text-xs font-bold text-orange-400 uppercase tracking-widest mt-1">Check contact {'>'} 90 jours</p>
                              </div>
                            </div>
                            <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm">
                              <ExternalLink className="w-6 h-6 text-orange-200 group-hover:text-orange-500" />
                            </div>
                          </a>

                          <a 
                            href={getInternetEligibilityUrl()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group flex items-center justify-between p-8 bg-telus-pastel-green/50 border-2 border-telus-green/10 rounded-[2.5rem] hover:bg-telus-pastel-green transition-all hover:scale-[1.02] active:scale-[0.98] shadow-sm"
                          >
                            <div className="flex items-center gap-8">
                              <div className="w-16 h-16 bg-white rounded-3xl flex items-center justify-center text-telus-green shadow-sm group-hover:shadow-md transition-all">
                                <Radar className="w-8 h-8" />
                              </div>
                              <div>
                                <p className="font-black text-telus-green text-2xl mb-1">Cible Fibre Optique</p>
                                <p className="text-xs font-bold text-telus-green/60 uppercase tracking-widest mt-1">Vérifier préqualification</p>
                              </div>
                            </div>
                            <div className="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm">
                              <ExternalLink className="w-6 h-6 text-telus-green/20 group-hover:text-telus-green" />
                            </div>
                          </a>
                        </div>
                      </section>

                      <section className="relative">
                        <div className="flex items-center justify-between mb-8 border-l-4 border-telus-purple/20 pl-6">
                          <h3 className="text-[11px] font-black text-telus-purple/40 uppercase tracking-[0.3em]">MÉTHODE & GUIDE</h3>
                          <button 
                            onClick={() => setShowTranscriptModal(true)}
                            className="text-xs font-black text-telus-purple hover:bg-telus-pastel-purple px-5 py-2.5 bg-telus-pastel-purple/50 rounded-xl transition-all flex items-center gap-3 border border-telus-lavender"
                          >
                            <History className="w-4 h-4" />
                            Analyser Script
                          </button>
                        </div>

                        <div className="bg-gradient-to-br from-telus-purple/5 to-telus-lavender/30 rounded-[3.5rem] p-12 border border-telus-lavender/50 relative overflow-hidden group shadow-inner">
                          <div className="absolute top-0 right-0 p-12 opacity-[0.03] group-hover:opacity-[0.08] pointer-events-none">
                            <Radar className="w-72 h-72 text-telus-purple" />
                          </div>
                          
                          <div className="relative z-10">
                            <div className="flex items-center gap-6 mb-10">
                              <div className="w-14 h-14 bg-white rounded-2xl shadow-sm flex items-center justify-center">
                                <Radar className="w-7 h-7 text-telus-purple" />
                              </div>
                              <div>
                                <p className="text-2xl font-black text-telus-purple leading-none">Coach SMB</p>
                                <p className="text-xs text-gray-500 font-bold uppercase tracking-widest mt-2 px-3 py-1 bg-white rounded-full inline-block">Intelligence Phase 0 & GUIDE</p>
                              </div>
                            </div>

                            {!coachingResult && !isCoachingLoading ? (
                              <div className="space-y-8">
                                <p className="text-xl text-gray-600 font-medium leading-relaxed max-w-lg">
                                  Identifiez vos arguments massue avec les <strong>Pépites</strong> factuelles pour briser la glace.
                                </p>
                                <button 
                                  onClick={handleGoogleCoaching}
                                  className="w-full py-6 bg-telus-purple text-white rounded-[1.5rem] font-black text-sm uppercase tracking-widest shadow-2xl shadow-telus-purple/40 hover:scale-[1.02] active:scale-[0.98] transition-all flex items-center justify-center gap-4"
                                >
                                  Préparer l'appel (Phase 0)
                                  <ArrowRight className="w-6 h-6" />
                                </button>
                              </div>
                            ) : isCoachingLoading ? (
                              <div className="py-20 flex flex-col items-center justify-center gap-8 text-telus-purple">
                                <div className="w-16 h-16 border-4 border-telus-purple/20 border-t-telus-purple rounded-full animate-spin" />
                                <p className="text-sm font-black uppercase tracking-[0.3em] animate-pulse">Recherche web TELUS en cours...</p>
                              </div>
                            ) : (
                              <div className="space-y-8">
                                <div className="prose prose-sm prose-telus max-w-none">
                                  <div className="bg-white/95 backdrop-blur-sm rounded-[2.5rem] p-12 border border-white max-h-[500px] overflow-y-auto custom-scrollbar shadow-inner">
                                    <ReactMarkdown>{coachingResult}</ReactMarkdown>
                                  </div>
                                </div>
                                <div className="flex gap-4">
                                  <button onClick={handleGoogleCoaching} className="flex-1 py-5 bg-white text-telus-purple border-2 border-telus-lavender rounded-[1.5rem] font-black text-xs uppercase tracking-widest hover:bg-telus-pastel-purple transition-all shadow-sm">
                                    Actualiser les Pépites
                                  </button>
                                  <button onClick={() => setCoachingResult(null)} className="px-10 py-5 bg-gray-100 text-gray-400 rounded-[1.5rem] font-black text-xs uppercase tracking-widest hover:text-gray-600 transition-all">
                                    Effacer
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </section>
                    </div>

                    {/* Right Column: CRM & Info */}
                    <div className="space-y-16">
                      <section>
                        <h3 className="text-[11px] font-black text-telus-purple/40 uppercase tracking-[0.3em] mb-8 border-l-4 border-gray-200 pl-6">Données Client & Suivi</h3>
                        
                        <div className="bg-gray-50/50 rounded-[3rem] p-12 border border-gray-100 space-y-10">
                          <div className="flex items-start gap-8 group/item">
                            <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center text-telus-purple shadow-sm group-hover/item:shadow-md transition-all shrink-0">
                              <Phone className="w-8 h-8" />
                            </div>
                            <div className="flex-1">
                              <p className="text-[11px] font-black uppercase tracking-widest text-gray-400 mb-2">Ligne Directe</p>
                              <div className="flex items-center gap-6">
                                <p className="text-3xl font-black text-telus-purple tracking-tighter">{selectedLead.phoneNumber}</p>
                                <button 
                                  onClick={() => handleCopy(selectedLead.phoneNumber, 'phone-detail')}
                                  className={`p-4 rounded-2xl transition-all ${copiedField === 'phone-detail' ? 'bg-telus-green/10 text-telus-green shadow-inner' : 'bg-white text-gray-300 hover:text-telus-purple shadow-sm'}`}
                                >
                                  {copiedField === 'phone-detail' ? <CopyCheck className="w-6 h-6" /> : <Copy className="w-6 h-6" />}
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-start gap-8 group/item">
                            <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center text-telus-purple shadow-sm group-hover/item:shadow-md transition-all shrink-0">
                              <MapPin className="w-8 h-8" />
                            </div>
                            <div className="flex-1">
                              <p className="text-[11px] font-black uppercase tracking-widest text-gray-400 mb-2">Localisation</p>
                              <div className="flex items-start gap-6">
                                <p className="text-2xl font-bold text-gray-700 leading-tight break-words max-w-sm">{selectedLead.address}</p>
                                <button 
                                  onClick={() => handleCopy(selectedLead.address, 'addr-detail')}
                                  className={`p-4 rounded-2xl transition-all shrink-0 ${copiedField === 'addr-detail' ? 'bg-telus-purple/10 text-telus-purple shadow-inner' : 'bg-white text-gray-300 hover:text-telus-purple shadow-sm'}`}
                                >
                                  {copiedField === 'addr-detail' ? <CopyCheck className="w-6 h-6" /> : <Copy className="w-6 h-6" />}
                                </button>
                              </div>
                              <a href={getGoogleMapsUrl(selectedLead.address)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-3 mt-6 text-xs font-black text-telus-purple bg-white px-8 py-4 rounded-2xl shadow-sm hover:translate-x-2 transition-transform uppercase tracking-widest">
                                Google Maps <ArrowRight className="w-4 h-4" />
                              </a>
                            </div>
                          </div>

                          {selectedLead.website && (
                            <div className="flex items-start gap-8 group/item">
                              <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center text-telus-purple shadow-sm group-hover/item:shadow-md transition-all shrink-0">
                                <Globe className="w-8 h-8" />
                              </div>
                              <div className="flex-1">
                                <p className="text-[11px] font-black uppercase tracking-widest text-gray-400 mb-2">Vitrine Web</p>
                                <a 
                                  href={selectedLead.website.startsWith('http') ? selectedLead.website : `https://${selectedLead.website}`} 
                                  target="_blank" 
                                  rel="noopener noreferrer" 
                                  className="text-2xl font-black text-telus-purple border-b-4 border-telus-purple/10 hover:border-telus-purple transition-all pb-1 break-all"
                                >
                                  {selectedLead.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
                                </a>
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-8">
                            <div className="bg-white/50 p-6 rounded-3xl border border-gray-100">
                              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">Opérateur Actuel</p>
                              <p className="text-lg font-black text-gray-700">{selectedLead.carrier || 'À vérifier'}</p>
                            </div>
                            <div className="bg-white/50 p-6 rounded-3xl border border-gray-100">
                              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">Identifiant SPID</p>
                              <p className="text-lg font-black text-telus-purple font-mono">{selectedLead.spid || 'Vérifier eligibility'}</p>
                            </div>
                          </div>
                        </div>

                        {/* CRM Notes */}
                        <div className="space-y-6">
                          <h3 className="text-xs font-black text-telus-purple uppercase tracking-[0.3em] mb-4">Journal de Bord</h3>
                          <textarea 
                            className="w-full p-8 bg-telus-pastel-gray border-2 border-telus-pastel-purple rounded-[2.5rem] text-lg outline-none focus:ring-8 focus:ring-telus-lavender/30 focus:border-telus-purple transition-all min-h-[200px] placeholder:text-gray-300 font-medium leading-relaxed"
                            placeholder="Détails de la conversation, objections, prochaines étapes..."
                            value={selectedLead.notes}
                            onChange={(e) => updateLeadNotes(selectedLead.id, e.target.value)}
                          />
                        </div>
                      </section>

                      {/* Footer CTA */}
                      <button 
                        onClick={() => setSelectedLead(null)}
                        className="w-full py-8 bg-telus-purple text-white rounded-[2rem] font-bold text-sm uppercase tracking-[0.4em] shadow-2xl shadow-telus-purple/30 hover:scale-[1.02] active:scale-[0.98] transition-all"
                      >
                        Quitter l'intelligence CRM
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Modal Analyse Script */}
      <AnimatePresence>
        {showTranscriptModal && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowTranscriptModal(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-md z-[60]"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-lg bg-white rounded-[2.5rem] shadow-2xl z-[70] p-8 overflow-hidden"
            >
              <div className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-telus-pastel-purple rounded-2xl flex items-center justify-center">
                    <History className="w-6 h-6 text-telus-purple" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-telus-purple">Analyse de Script</h3>
                    <p className="text-[10px] text-gray-500 font-bold uppercase tracking-widest mt-1">Méthode d'Alexis</p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowTranscriptModal(false)}
                  className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                >
                  <X className="w-5 h-5 text-gray-400" />
                </button>
              </div>

              <div className="space-y-6">
                <div>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3 px-1">Collez votre transcript ou résumé d'appel</label>
                  <textarea 
                    value={transcriptInput}
                    onChange={(e) => setTranscriptInput(e.target.value)}
                    placeholder="Ex: Moi: Bonjour... Client: Pas intéressé... Moi: Mais j'ai vu que..."
                    className="w-full p-6 bg-gray-50 border-2 border-gray-100 rounded-3xl min-h-[250px] outline-none focus:border-telus-purple transition-all text-sm font-medium leading-relaxed"
                  />
                </div>

                <div className="flex gap-3">
                  <button 
                    onClick={() => setShowTranscriptModal(false)}
                    className="flex-1 py-4 bg-gray-100 text-gray-500 rounded-2xl font-black uppercase text-xs tracking-widest transition-all hover:bg-gray-200"
                  >
                    Annuler
                  </button>
                  <button 
                    onClick={handleTranscriptAnalysis}
                    disabled={isCoachingLoading || !transcriptInput}
                    className="flex-[2] py-4 bg-telus-purple text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg shadow-telus-purple/20 transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
                  >
                    {isCoachingLoading ? (
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>Analyser <ArrowRight className="w-4 h-4" /> </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Footer / Disclaimer */}
      <footer className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 text-center text-[10px] font-bold text-gray-400 uppercase tracking-[0.2em]">
        Propulsé par Gemini AI • Optimisé pour Telus Business Québec
      </footer>
    </div>
  );
}
