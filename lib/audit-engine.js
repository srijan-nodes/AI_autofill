/**
 * Audits AI-generated content.
 */
export class AuditEngine {
  constructor(ollamaClient, memoryManager) {
    this.ollama = ollamaClient;
    this.memory = memoryManager;
  }

  async auditField(fieldValue, fieldType, fieldLabel, context) {
    const prompt = `
You are a strict Auditor.

Field Type: ${fieldType}
Field Label: ${fieldLabel}
Generated Value: ${fieldValue}

Data:
---
${context}
---

RULES:
1. Your ONLY task is to evaluate the "Generated Value" against the "Data".
2. Verify factual claims and flag inconsistencies.
3. NEVER summarize the "Data" or projects. NEVER write about what the project does unless it directly contradicts the "Generated Value".
4. Keep the "note" extremely short (maximum 1 sentence).
5. Respond strictly in JSON format: {"status": "verified"|"warning"|"error", "note": "explanation string"}
    `;

    try {
      const response = await this.ollama.chat([{ role: 'user', content: prompt }], { temperature: 0.1 });
      const cleanJson = this.ollama.extractCleanAnswer(response).match(/\{[\s\S]*\}/);
      if (cleanJson) {
        return JSON.parse(cleanJson[0]);
      }
      return { status: 'warning', note: 'Failed to parse audit response' };
    } catch (e) {
      console.error('Field audit error:', e);
      return { status: 'warning', note: 'Audit threw an exception.' };
    }
  }

  async runFullAudit() {
    const profile = await this.memory.loadProfile();
    const memory = await this.memory.loadMemory();
    
    const prompt = `
Perform a full audit of all claims in the memory against the profile.
Look for inconsistencies, unsupported claims, and exaggerations.

Profile:
${profile}

Memory:
${memory}

Output a JSON array of findings. Format: [{"claim": "...", "source": "...", "status": "warning"|"error", "evidence": "...", "note": "..."}]
    `;

    try {
      const response = await this.ollama.chat([{ role: 'user', content: prompt }], { temperature: 0.2 });
      const cleanJson = this.ollama.extractCleanAnswer(response).match(/\[[\s\S]*\]/);
      if (cleanJson) {
        return JSON.parse(cleanJson[0]);
      }
      return [];
    } catch (e) {
      console.error('Full audit error:', e);
      return [];
    }
  }
}
