/**
 * Client to interact with local Ollama instance.
 */
export class OllamaClient {
  /**
   * @param {string} host Base URL for Ollama.
   */
  constructor(host = 'http://127.0.0.1:11434') {
    this.host = host;
    this._requestQueue = Promise.resolve();
  }

  /**
   * Reads settings from storage.
   * @returns {Promise<{model: string, host: string}>}
   */
  async _getSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['settings', 'ollamaModel', 'ollamaHost'], (result) => {
        const settings = result.settings || {};
        const model = settings.ollama?.defaultModel || result.ollamaModel || 'gemma4-autofill';
        const host = settings.ollama?.host || result.ollamaHost || this.host;
        resolve({ model, host });
      });
    });
  }

  /**
   * Checks if Ollama server is reachable and auto-detects working host.
   * @returns {Promise<boolean>}
   */
  async isAvailable() {
    const settings = await this._getSettings();
    const candidateHosts = [settings.host, 'http://127.0.0.1:11434', 'http://localhost:11434'];
    
    for (const h of candidateHosts) {
      if (!h) continue;
      try {
        const response = await fetch(`${h}/`);
        if (response.ok) {
          this.host = h;
          return true;
        }
      } catch (e) {}
    }
    return false;
  }

  /**
   * Fetches list of available models.
   * @returns {Promise<string[]>}
   */
  async listModels() {
    try {
      await this.isAvailable();
      const response = await fetch(`${this.host}/api/tags`);
      const data = await response.json();
      return (data.models || []).map(m => m.name);
    } catch (e) {
      return [];
    }
  }

  /**
   * Sends a chat request to Ollama.
   * @param {Array<{role: string, content: string}>} messages 
   * @param {Object} options 
   * @returns {Promise<string>}
   */
  async chat(messages, options = {}) {
    const task = async () => {
      const settings = await this._getSettings();
      const model = options.model || settings.model;
      
      // Ensure working host is resolved
      if (!this.host) {
        await this.isAvailable();
      }

      const requestBody = {
        model,
        messages,
        stream: false,
        options: {
          temperature: options.temperature !== undefined ? options.temperature : 0.3
        }
      };

      try {
        const response = await fetch(`${this.host}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody)
        });
        if (!response.ok) {
          throw new Error(`Ollama API error: ${response.status} ${response.statusText}`);
        }
        const data = await response.json();
        return data.message?.content || '';
      } catch (e) {
        console.error('Ollama chat error:', e);
        throw e;
      }
    };

    // Chain the task onto the queue to ensure sequential execution
    const resultPromise = this._requestQueue.then(task, task);
    // Ensure the queue itself never gets stuck in a rejected state
    this._requestQueue = resultPromise.then(() => {}, () => {});
    return resultPromise;
  }

  /**
   * Strips think tags from raw response.
   * @param {string} rawContent 
   * @returns {string}
   */
  extractCleanAnswer(rawContent) {
    if (!rawContent) return '';
    return rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  }
}
