import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

// Load environment variables from .env file for local development
try {
  dotenv.config();
} catch (e) {
  console.error("Failed to load .env config:", e);
}

// Derive __dirname in ES Modules context
let __filename = "";
let __dirname = "";
try {
  __filename = fileURLToPath(import.meta.url);
  __dirname = path.dirname(__filename);
} catch (e) {
  console.error("Failed to derive paths:", e);
}

async function startServer() {
  try {
    const app = express();
    const PORT = Number(process.env.PORT) || 3000;

    // 1. Register express.json() middleware
    app.use(express.json());

    // 2. Register all API routes
    app.post("/api/parse-tasks", async (req, res) => {
      try {
        const { brainDump, deadline } = req.body;

        if (!brainDump || typeof brainDump !== 'string' || brainDump.trim().length === 0) {
          return res.status(400).json({ error: "Missing or invalid brainDump text" });
        }

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
          console.error("GEMINI_API_KEY is not defined in the environment.");
          return res.status(500).json({ error: "Gemini API key is not configured" });
        }

        // Initialize the official Google Gen AI SDK inside a guarded try/catch
        let ai;
        try {
          ai = new GoogleGenAI({ apiKey });
        } catch (initErr: any) {
          console.error("Failed to initialize GoogleGenAI client:", initErr);
          return res.status(500).json({ error: "Failed to initialize Gemini Client: " + initErr.message });
        }

        // Construct an optimized, professional coaching prompt
        const prompt = `
You are an expert personal productivity coach specializing in helping users organize chaotic thought patterns.
The user has provided a "Brain Dump" containing a mix of tasks, notes, anxieties, and thoughts for their day.
They have also provided an optional deadline or target date.

Your task is to:
1. Deconstruct the user's brain dump into actionable, clean, single tasks.
2. Estimate a realistic, practical duration for each task in minutes.
3. Prioritize the tasks intelligently in the most logical sequence of execution (e.g., tackle high cognitive tasks when energy is high, or urgent items first).
4. For each task, generate 2-3 highly motivating, objective bullet points explaining "Why this first?" (e.g., "Highest cognitive ROI", "Immediate win to clear passive anxiety").
5. For each task, generate one short encouraging, soothing sentence to minimize friction and procrastination.

User's Brain Dump:
"""
${brainDump}
"""

${deadline ? `Overall Deadline / Target Date: "${deadline}"` : ""}

Analyze the thoughts, organize them into tasks, and return them strictly in the requested JSON structure.
`;

        console.log("Calling Gemini API with brain dump length:", brainDump.length);

        // Call Gemini 2.5 Flash with structured output schema enforcement
        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash",
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: {
                tasks: {
                  type: "ARRAY",
                  items: {
                    type: "OBJECT",
                    properties: {
                      text: { 
                        type: "STRING", 
                        description: "The clean task description, stripped of list numbering, checkboxes, or markdown bullets." 
                      },
                      estimatedMinutes: { 
                        type: "INTEGER", 
                        description: "Realistic estimated minutes to complete this task. Must be a positive integer." 
                      },
                      whyThisFirst: {
                        type: "ARRAY",
                        items: { type: "STRING" },
                        description: "2 to 3 concise, objective bullet points explaining why this task is prioritized in this order."
                      },
                      encouragement: { 
                        type: "STRING", 
                        description: "One short encouraging, soothing sentence to help the user get started without overwhelm." 
                      }
                    },
                    required: ["text", "estimatedMinutes", "whyThisFirst", "encouragement"]
                  }
                }
              },
              required: ["tasks"]
            }
          }
        });

        const responseText = response.text;
        if (!responseText) {
          throw new Error("No response content received from Gemini");
        }

        console.log("Gemini parsed tasks successfully.");
        const parsedData = JSON.parse(responseText);

        // Return the structured tasks array
        res.json(parsedData);

      } catch (error: any) {
        console.error("Error during task parsing in server:", error);
        res.status(500).json({ 
          error: error.message || "Failed to process brain dump using Gemini" 
        });
      }
    });

    // 3. Register Vite middleware (development) or Static file serving (production)
    if (process.env.NODE_ENV !== "production") {
      console.log("Integrating Vite development middleware...");
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa",
      });
      app.use(vite.middlewares);
      console.log("Vite development middleware integrated successfully.");
    } else {
      const distPath = path.join(process.cwd(), "dist");
      app.use(express.static(distPath));
      app.get("*", (req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
      console.log("Serving static files from dist directory in production mode.");
    }

    // 4. Finally, start listening on the designated PORT
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server listening on port ${PORT}`);
    });

  } catch (setupErr) {
    console.error("Critical error during server setup:", setupErr);
    process.exit(1);
  }
}

startServer().catch((startupErr) => {
  console.error("Critical server startup crash:", startupErr);
  process.exit(1);
});
