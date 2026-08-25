/**
 * Manages memory persistence.
 */
export class MemoryManager {
  /**
   * Computes a simple djb2 hash.
   * @param {string} str 
   * @returns {string}
   */
  computeHash(str) {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) + hash) + str.charCodeAt(i);
    }
    return hash.toString(16);
  }

  async loadProfile() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['profile_md'], (res) => resolve(res.profile_md || ''));
    });
  }

  async saveProfile(mdContent) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ profile_md: mdContent }, resolve);
    });
  }

  async loadMemory() {
    return new Promise((resolve) => {
      const template = '# AI Memory\n\n## GitHub Projects\n\n## Local Projects\n\n## Audit Findings\n';
      chrome.storage.local.get(['ai_memory_md'], (res) => resolve(res.ai_memory_md || template));
    });
  }

  async saveMemory(mdContent) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ ai_memory_md: mdContent }, resolve);
    });
  }

  async getEntry(type, id) {
    const memory = await this.loadMemory();
    const regex = new RegExp(`### \\[${type}\\] ${id}[\\s\\S]*?(?=### \\[|## |$)`, 'g');
    const match = regex.exec(memory);
    return match ? match[0].trim() : null;
  }

  async updateEntry(type, id, data) {
    let memory = await this.loadMemory();
    const entryHeader = `### [${type}] ${id}`;
    const newEntry = `${entryHeader}\nLast Scanned: ${data.lastScanned}\nHash: ${data.contentHash}\n\n${data.summary}\n`;
    
    const regex = new RegExp(`### \\[${type}\\] ${id}[\\s\\S]*?(?=### \\[|## |$)`, 'g');
    if (regex.test(memory)) {
      // Replace existing entry
      memory = memory.replace(regex, newEntry);
    } else {
      // Insert under the correct heading
      const targetHeading = type === 'github' ? '## GitHub Projects' : '## Local Projects';
      if (memory.includes(targetHeading)) {
        memory = memory.replace(targetHeading, `${targetHeading}\n\n${newEntry}`);
      } else {
        // Fallback if structure is broken
        memory += `\n${targetHeading}\n\n${newEntry}`;
      }
    }
    await this.saveMemory(memory);
  }

  async removeEntry(type, id) {
    let memory = await this.loadMemory();
    const regex = new RegExp(`### \\[${type}\\] ${id}[\\s\\S]*?(?=### \\[|## |$)`, 'g');
    memory = memory.replace(regex, '').trim();
    await this.saveMemory(memory);
  }

  async isStale(type, id, newHash) {
    const entry = await this.getEntry(type, id);
    if (!entry) return true;
    const hashMatch = entry.match(/Hash:\s*([a-zA-Z0-9]+)/);
    if (!hashMatch) return true;
    return hashMatch[1] !== newHash;
  }

  async appendAuditFindings(findings) {
    let memory = await this.loadMemory();
    const auditStr = findings.map(f => `- [${f.status.toUpperCase()}] ${f.claim}: ${f.note}`).join('\n');
    
    if (memory.includes('## Audit Findings')) {
      memory = memory.replace('## Audit Findings', `## Audit Findings\n${auditStr}`);
    } else {
      memory += `\n## Audit Findings\n${auditStr}\n`;
    }
    await this.saveMemory(memory);
  }

  async exportMemory() {
    const profile = await this.loadProfile();
    const memory = await this.loadMemory();
    return { profile, memory };
  }

  async clearMemory() {
    await this.saveMemory('# AI Memory\n\n## GitHub Projects\n\n## Local Projects\n\n## Audit Findings\n');
  }
}
