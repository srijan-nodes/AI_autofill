/**
 * Manages form filling sessions.
 */
export class TempSession {
  async _getSessions() {
    return new Promise(resolve => {
      chrome.storage.session.get(['autofill_sessions'], res => {
        resolve(res.autofill_sessions || {});
      });
    });
  }

  async _saveSessions(sessions) {
    return new Promise(resolve => {
      chrome.storage.session.set({ autofill_sessions: sessions }, resolve);
    });
  }

  async createSession(pageUrl, pageTitle, model) {
    const sessions = await this._getSessions();
    const sessionId = 'session_' + Date.now();
    sessions[sessionId] = {
      sessionId,
      pageUrl,
      pageTitle,
      model,
      timestamp: Date.now(),
      fields: []
    };
    await this._saveSessions(sessions);
    return sessionId;
  }

  async addField(sessionId, fieldData) {
    const sessions = await this._getSessions();
    if (!sessions[sessionId]) return;
    sessions[sessionId].fields.push({
      fieldId: fieldData.fieldId,
      domSelector: fieldData.domSelector,
      detectedType: fieldData.detectedType,
      label: fieldData.label,
      generatedValue: null,
      auditStatus: 'pending',
      auditNote: '',
      userDecision: null,
      userEditedValue: null,
      committed: false
    });
    await this._saveSessions(sessions);
  }

  async updateFieldValue(sessionId, fieldId, value) {
    const sessions = await this._getSessions();
    if (!sessions[sessionId]) return;
    const field = sessions[sessionId].fields.find(f => f.fieldId === fieldId);
    if (field) field.generatedValue = value;
    await this._saveSessions(sessions);
  }

  async updateFieldAudit(sessionId, fieldId, status, note) {
    const sessions = await this._getSessions();
    if (!sessions[sessionId]) return;
    const field = sessions[sessionId].fields.find(f => f.fieldId === fieldId);
    if (field) {
      field.auditStatus = status;
      field.auditNote = note;
    }
    await this._saveSessions(sessions);
  }

  async approveField(sessionId, fieldId) {
    const sessions = await this._getSessions();
    if (!sessions[sessionId]) return;
    const field = sessions[sessionId].fields.find(f => f.fieldId === fieldId);
    if (field) field.userDecision = 'approved';
    await this._saveSessions(sessions);
  }

  async rejectField(sessionId, fieldId) {
    const sessions = await this._getSessions();
    if (!sessions[sessionId]) return;
    const field = sessions[sessionId].fields.find(f => f.fieldId === fieldId);
    if (field) field.userDecision = 'rejected';
    await this._saveSessions(sessions);
  }

  async editField(sessionId, fieldId, newValue) {
    const sessions = await this._getSessions();
    if (!sessions[sessionId]) return;
    const field = sessions[sessionId].fields.find(f => f.fieldId === fieldId);
    if (field) {
      field.userEditedValue = newValue;
      field.auditStatus = 'pending';
    }
    await this._saveSessions(sessions);
  }

  async markCommitted(sessionId, fieldId) {
    const sessions = await this._getSessions();
    if (!sessions[sessionId]) return;
    const field = sessions[sessionId].fields.find(f => f.fieldId === fieldId);
    if (field) field.committed = true;
    await this._saveSessions(sessions);
  }

  async getSession(sessionId) {
    const sessions = await this._getSessions();
    return sessions[sessionId] || null;
  }

  async getSessionSummary(sessionId) {
    const session = await this.getSession(sessionId);
    if (!session) return null;
    
    return session.fields.reduce((acc, f) => {
      acc.total++;
      if (f.generatedValue !== null) acc.generated++;
      if (f.auditStatus !== 'pending') acc.audited++;
      if (f.userDecision === 'approved') acc.approved++;
      if (f.userDecision === 'rejected') acc.rejected++;
      if (f.committed) acc.committed++;
      if (!f.userDecision && f.generatedValue !== null) acc.pending++;
      return acc;
    }, { total: 0, generated: 0, audited: 0, approved: 0, rejected: 0, committed: 0, pending: 0 });
  }

  async getActiveSession() {
    const sessions = await this._getSessions();
    const sortedIds = Object.keys(sessions).sort((a, b) => sessions[b].timestamp - sessions[a].timestamp);
    return sortedIds.length > 0 ? sessions[sortedIds[0]] : null;
  }

  async deleteSession(sessionId) {
    const sessions = await this._getSessions();
    delete sessions[sessionId];
    await this._saveSessions(sessions);
  }
}
