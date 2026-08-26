/**
 * ContextBuilder groups profile and memory context.
 */
export class ContextBuilder {
  /**
   * @param {Object} memoryManager 
   */
  constructor(memoryManager) {
    this.memoryManager = memoryManager;
  }

  truncateToTokenLimit(text, maxTokens) {
    const approxChars = maxTokens * 4;
    if (text.length <= approxChars) return text;
    return text.substring(0, approxChars) + '... [TRUNCATED]';
  }

  async buildContext(fieldType, fieldLabel) {
    const profile = await this.memoryManager.loadProfile();
    const memory = await this.memoryManager.loadMemory();
    
    // Load job context if user extracted it
    const { activeJobContext } = await chrome.storage.local.get('activeJobContext');
    const jobContextStr = activeJobContext ? `\n\n[JOB LISTING CONTEXT]\n${this.truncateToTokenLimit(activeJobContext, 1500)}` : '';
    
    const simpleFields = ['firstName', 'lastName', 'fullName', 'email', 'phone', 'location', 'linkedin', 'github', 'portfolio', 'workAuth', 'salary', 'gender', 'ethnicity', 'veteranStatus', 'disability', 'education'];
    
    const experienceFields = ['experience', 'jobTitle', 'startDate', 'endDate', 'company'];

    // For simple/personal fields and education, ONLY provide the user profile
    if (simpleFields.includes(fieldType)) {
      return `[USER PROFILE]\n${this.truncateToTokenLimit(profile, 1000)}`;
    }
    
    // For experience fields, ONLY provide the user profile (to prevent GitHub projects from confusing the LLM)
    // PLUS the Job Listing Context so it can tailor the experience.
    if (experienceFields.includes(fieldType)) {
      return `[USER PROFILE]\n${this.truncateToTokenLimit(profile, 1500)}${jobContextStr}`;
    }

    // For complex fields (cover letter, unknown, freeText, skills), provide everything
    return `
[USER PROFILE]
${this.truncateToTokenLimit(profile, 800)}

[AI RESEARCH (Project Summaries)]
${this.truncateToTokenLimit(memory, 1500)}${jobContextStr}
    `.trim();
  }

  async buildFullContext() {
    const profile = await this.memoryManager.loadProfile();
    const memory = await this.memoryManager.loadMemory();
    
    return `
[USER PROFILE]
${profile}

[AI RESEARCH]
${memory}
    `.trim();
  }
}
