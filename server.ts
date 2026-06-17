import express from "express";
import path from "path";
import axios from "axios";
import cookieParser from "cookie-parser";
import jsforce from "jsforce";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());
  app.use(cookieParser());

  // GEMINI SETUP
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    console.log("GEMINI_API_KEY detected (Length:", apiKey.length, ")");
  }
  const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;
  
   const MOCK_ANALYZE = `
1. **Ce qui a bien fonctionné**
- L'introduction était chaleureuse et a brisé la glace rapidement.
- Bonne alternance entre questions ouvertes et écoute active.

2. **Opportunités d'amélioration**
- Le bridge vers le produit était un peu brusque. Travaille davantage sur la transition "GUIDE".
- N'a pas assez creusé le levier **Argent**.`;

  const LOGIN_URL = "https://login.salesforce.com";
  
  const APP_URL = process.env.APP_URL || "http://localhost:3000";
  const SF_REDIRECT_URI = `${APP_URL}/api/auth/callback`;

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

  // API Routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // --- GEMINI ENDPOINTS ---
  app.post("/api/gemini/generate-leads", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: "La clé d'API Gemini (GEMINI_API_KEY) est manquante. Veuillez l'ajouter dans les paramètres." });
    }
    if (!ai) return res.status(500).json({ error: "Gemini API non configurée sur le serveur" });
    
    try {
      const { prompt } = req.body;
      const response = await ai.models.generateContent({
        model: "gemini-2.0-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          tools: [{ googleSearch: {} }]
        }
      });
      res.json({ text: response.text });
    } catch (error: any) {
      const errorMessage = error.message?.includes('API key not valid') || error.message?.includes('API_KEY_INVALID')
        ? "La clé d'API Gemini (GEMINI_API_KEY) n'est pas valide. Veuillez la vérifier dans les paramètres."
        : error.message;
      res.status(500).json({ error: errorMessage });
    }
  });

  app.post("/api/gemini/coach/prepare", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: "La clé d'API Gemini (GEMINI_API_KEY) est manquante. Veuillez l'ajouter dans les paramètres." });
    }
    if (!ai) return res.status(500).json({ error: "Gemini API non configurée sur le serveur" });
    
    try {
      const { prompt } = req.body;
      const response = await ai.models.generateContent({
        model: "gemini-2.0-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          tools: [{ googleSearch: {} }]
        }
      });
      res.json({ text: response.text });
    } catch (error: any) {
      const errorMessage = error.message?.includes('API key not valid') || error.message?.includes('API_KEY_INVALID')
        ? "La clé d'API Gemini (GEMINI_API_KEY) n'est pas valide. Veuillez la vérifier dans les paramètres."
        : error.message;
      res.status(500).json({ error: errorMessage });
    }
  });

  app.post("/api/gemini/coach/analyze", async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({ error: "La clé d'API Gemini (GEMINI_API_KEY) est manquante. Veuillez l'ajouter dans les paramètres." });
    }
    if (!ai) return res.status(500).json({ error: "Gemini API non configurée sur le serveur" });
    
    try {
      const { prompt } = req.body;
      const response = await ai.models.generateContent({
        model: "gemini-2.0-flash",
        contents: [{ role: "user", parts: [{ text: prompt }] }]
      });
      res.json({ text: response.text });
    } catch (error: any) {
      const errorMessage = error.message?.includes('API key not valid') || error.message?.includes('API_KEY_INVALID')
        ? "La clé d'API Gemini (GEMINI_API_KEY) n'est pas valide. Veuillez la vérifier dans les paramètres."
        : error.message;
      res.status(500).json({ error: errorMessage });
    }
  });

  // --- AUTH ---
  app.post("/api/auth/login", (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ error: "Email requis" });

    const lowerEmail = email.toLowerCase().trim();
    if (AUTHORIZED_USERS.includes(lowerEmail)) {
      res.cookie("user_email", lowerEmail, {
        httpOnly: false, secure: true, sameSite: "none", maxAge: 30 * 24 * 3600 * 1000
      });
      res.json({ success: true, email: lowerEmail });
    } else {
      res.status(403).json({ error: "Adresse courriel non autorisée" });
    }
  });

  app.get("/api/google/existing-businesses", async (req, res) => {
    res.json({ businesses: [] });
  });

  app.post("/api/google/export", async (req, res) => {
    res.status(410).json({ error: "Google Sheets export non supporté sans configuration. Utilisez l'export CSV." });
  });

  // 1. Generate OAuth URL
  app.get("/api/auth/url", (req, res) => {
    return res.status(500).json({ error: "L'authentification Salesforce a été retirée." });
  });

  // 2. OAuth Callback
  app.get("/api/auth/callback", async (req, res) => {
    return res.status(500).send("L'authentification Salesforce a été retirée.");
  });

  // 3. Salesforce Lead Search (Mock/Draft)
  app.get("/api/salesforce/search", async (req, res) => {
    const { phone } = req.query;
    const tokensStr = req.cookies.sf_tokens;

    if (!tokensStr) {
      return res.status(401).json({ error: "Not authenticated with Salesforce" });
    }

    try {
      const tokens = JSON.parse(tokensStr);
      const conn = new jsforce.Connection({
        instanceUrl: tokens.instance_url,
        accessToken: tokens.access_token
      });

      const formattedPhone = (phone as string).replace(/\D/g, '');
      const sosl = `FIND {${formattedPhone}} IN PHONE FIELDS RETURNING Lead(Id, Name, Status, Company)`;
      const results = await conn.search(sosl);
      
      res.json(results);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
