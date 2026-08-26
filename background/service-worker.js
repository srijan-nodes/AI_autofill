import { OllamaClient } from '../lib/ollama-client.js';
import { GitHubClient } from '../lib/github-client.js';
import { parseMarkdown } from '../lib/md-parser.js';
import { MemoryManager } from '../lib/memory-manager.js';
import { TempSession } from '../lib/temp-session.js';
import { ContextBuilder } from '../lib/context-builder.js';
import { AISummarizer } from '../lib/ai-summarizer.js';
import { AuditEngine } from '../lib/audit-engine.js';

const ollamaClient = new OllamaClient();
const memoryManager = new MemoryManager();
const tempSession = new TempSession();
const contextBuilder = new ContextBuilder(memoryManager);
const aiSummarizer = new AISummarizer(ollamaClient);
const auditEngine = new AuditEngine(ollamaClient, memoryManager);

let activeTabId = null;

// Ensure side panel is not opened on action click, but via extension popup logic
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);

function broadcastMessage(message) {
  chrome.runtime.sendMessage(message).catch(() => {});
}

/**
 * Gets the user's model settings from storage.
 * @returns {Promise<{defaultModel: string, temperature: number, modelRouting: Object}>}
 */
async function getModelSettings() {
  const data = await chrome.storage.local.get('settings');
  const settings = data.settings || {};
  return {
    defaultModel: settings.ollama?.defaultModel || 'gemma4-autofill',
    temperature: settings.ollama?.temperature || 0.1,
    modelRouting: settings.modelRouting || {
      simple: 'gemma4-autofill',
      complex: 'gemma4-autofill',
      custom: 'gemma4-autofill'
    }
  };
}

/**
 * Determines which model to use based on field type.
 */
function getModelForField(fieldType, modelRouting) {
  const simpleFields = ['firstName', 'lastName', 'fullName', 'email', 'phone', 'location', 'linkedin', 'github', 'portfolio'];
  const complexFields = ['coverLetter', 'freeText', 'experience'];
  if (simpleFields.includes(fieldType)) return modelRouting.simple;
  if (complexFields.includes(fieldType)) return modelRouting.complex;
  return modelRouting.custom;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const action = message.action || message.type;
  switch (action) {
    case 'START_AUTOFILL': {
      activeTabId = message.tabId;
      // Content script is auto-injected via manifest content_scripts.
      // PING to check if it's loaded, fall back to programmatic injection if not.
      chrome.tabs.sendMessage(activeTabId, { action: 'PING' }, async (response) => {
        const { ignoredFields = [] } = await chrome.storage.local.get('ignoredFields');
        if (chrome.runtime.lastError || !response) {
          // Content script not present (e.g. restricted page) — inject manually
          chrome.scripting.executeScript({
            target: { tabId: activeTabId, allFrames: true },
            files: ['content/content.js']
          }).then(() => {
            return chrome.scripting.insertCSS({
              target: { tabId: activeTabId, allFrames: true },
              files: ['content/content.css']
            });
          }).then(() => {
            chrome.tabs.sendMessage(activeTabId, { action: 'SCAN_PAGE', ignoredFields });
          }).catch(err => {
            broadcastMessage({ action: 'ERROR', message: `Failed to inject scripts: ${err.message}` });
          });
        } else {
          // Content script already loaded — just scan
          chrome.tabs.sendMessage(activeTabId, { action: 'SCAN_PAGE', ignoredFields });
        }
      });
      break;
    }

    case 'IGNORE_FIELD': {
      (async () => {
        try {
          const { ignoredFields = [] } = await chrome.storage.local.get('ignoredFields');
          if (!ignoredFields.includes(message.selector)) {
            ignoredFields.push(message.selector);
            await chrome.storage.local.set({ ignoredFields });
          }
        } catch (err) {
          console.error('Failed to ignore field:', err);
        }
      })();
      break;
    }
    
    case 'FIELDS_DETECTED': {
      if (!sender.tab) break;
      (async () => {
        try {
          if (message.pageText) {
            // Automatically update the job context for this tab's page so we never use stale context!
            await chrome.storage.local.set({ activeJobContext: message.pageText });
          }

          const sessionId = await tempSession.createSession(sender.tab.url, sender.tab.title, 'default');
          const fields = message.fields || [];
          const settings = await getModelSettings();
          
          for (const field of fields) {
            await tempSession.addField(sessionId, field);
          }
          
          const initialSession = await tempSession.getSession(sessionId);
          broadcastMessage({ action: 'SESSION_STARTED', session: initialSession });
          
          // Process fields sequentially to prevent overloading local LLM and triggering browser timeouts
          for (const field of fields) {
            try {
              const context = await contextBuilder.buildContext(field.detectedType, field.label || field.fieldId);
              const model = getModelForField(field.detectedType, settings.modelRouting);
              
              const currentSettings = await chrome.storage.local.get('settings');
              let customPref = currentSettings.settings?.fieldPreferences?.custom?.[field.label || field.fieldId];
              
              // CRITICAL FIX: If the user previously saved a massive answer (like a cover letter),
              // it's strictly tied to that old job context. We MUST NOT reuse it for a new job.
              if (customPref && customPref.length > 100) {
                customPref = null;
              }

              const systemPrompt = `You are the applicant applying for a job.
You are provided with documents containing your personal context (resume and project summaries).
Your task is to answer the specific question asked by the form field.
RULES:
1. STRICTLY use the provided documents. DO NOT use your internal memory or hallucinate facts. If the answer is not in the documents, leave it blank.
2. For simple fields (Name, Email, Phone, Links), output ONLY the exact raw value, nothing else.
3. For multi-part questions (e.g., "company, duration, role"), you MUST extract ALL requested details. DO NOT write conversational sentences. Output concise, comma-separated form data (e.g., "Ecoterra Collective, July-Aug 2026 (2 months), Full Stack AI Intern").
4. For long-form textareas (e.g., "Tell us about a project"), provide a direct, concise summary without conversational filler.
5. Do not include markdown formatting or <think> tags. Output ONLY the text that should be typed into the text box.`;

              const userPrompt = `--- PROVIDED DOCUMENTS ---
${context}
--------------------------${customPref ? `\n\n--- PREVIOUSLY SAVED ANSWER FOR THIS EXACT FIELD ---\n${customPref}\n------------------------------------------------------` : ''}

Form Question / Field Label: "${field.label}"
Field Type: ${field.detectedType}

Based exclusively on the provided documents above${customPref ? ' AND strictly outputting the PREVIOUSLY SAVED ANSWER' : ''}, what exact text do you type into this field to answer the question?
Provide ONLY the final answer text:`;
              
              const rawResponse = await ollamaClient.chat([
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userPrompt }
              ], { model, temperature: settings.temperature });
              
              const value = ollamaClient.extractCleanAnswer(rawResponse);
              await tempSession.updateFieldValue(sessionId, field.fieldId, value);
              
              const session = await tempSession.getSession(sessionId);
              const updatedField = session.fields.find(f => f.fieldId === field.fieldId);
              broadcastMessage({ action: 'FIELD_READY', sessionId, field: updatedField });
              
              // Audit the generated value using the exact same context to prevent memory hallucinations
              const auditResult = await auditEngine.auditField(value, field.detectedType, field.label, context);
              await tempSession.updateFieldAudit(sessionId, field.fieldId, auditResult.status, auditResult.note);
              
              broadcastMessage({
                action: 'AUDIT_READY',
                sessionId,
                fieldId: field.fieldId,
                auditStatus: auditResult.status,
                auditNote: auditResult.note
              });
            } catch (err) {
              broadcastMessage({ action: 'ERROR', message: `Failed to process field ${field.label}: ${err.message}` });
            }
          }
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Session creation failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'FIELD_FILLED': {
      if (message.success) {
        (async () => {
          try {
            // Find the session containing this field
            const allSessions = await chrome.storage.session.get(null);
            for (const [key, session] of Object.entries(allSessions)) {
              if (!key.startsWith('session_') || !session.fields) continue;
              const field = session.fields.find(f => f.fieldId === message.fieldId);
              if (field) {
                await tempSession.markCommitted(session.sessionId, message.fieldId);
                broadcastMessage({ action: 'FIELD_COMMITTED', sessionId: session.sessionId, fieldId: message.fieldId });
                if (sender.tab) {
                  chrome.tabs.sendMessage(sender.tab.id, { 
                    action: 'HIGHLIGHT_FIELD', 
                    selector: field.domSelector, 
                    status: 'approved' 
                  });
                }
                break;
              }
            }
          } catch (err) {
            broadcastMessage({ action: 'ERROR', message: `Commit tracking failed: ${err.message}` });
          }
        })();
      } else {
        broadcastMessage({ action: 'ERROR', message: `Failed to fill field ${message.fieldId}` });
      }
      break;
    }

    case 'APPROVE_FIELD': {
      (async () => {
        try {
          // Recover activeTabId if the service worker restarted
          let targetTabId = activeTabId;
          if (!targetTabId) {
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tabs && tabs.length > 0) targetTabId = tabs[0].id;
          }
          if (!targetTabId) return;

          const session = await tempSession.getSession(message.sessionId);
          if (!session) return;
          const field = session.fields.find(f => f.fieldId === message.fieldId);
          if (!field) return;
          
          await tempSession.approveField(message.sessionId, message.fieldId);
          const valueToFill = field.userEditedValue || field.generatedValue;
          chrome.tabs.sendMessage(targetTabId, {
            action: 'FILL_FIELD',
            selector: field.domSelector,
            value: valueToFill,
            fieldType: field.detectedType,
            fieldId: field.fieldId
          });
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Approve failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'REJECT_FIELD': {
      (async () => {
        try {
          await tempSession.rejectField(message.sessionId, message.fieldId);
          
          let targetTabId = activeTabId;
          if (!targetTabId) {
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tabs && tabs.length > 0) targetTabId = tabs[0].id;
          }
          
          if (targetTabId) {
            const session = await tempSession.getSession(message.sessionId);
            if (session) {
              const field = session.fields.find(f => f.fieldId === message.fieldId);
              if (field) {
                chrome.tabs.sendMessage(targetTabId, {
                  action: 'HIGHLIGHT_FIELD',
                  selector: field.domSelector,
                  status: 'rejected'
                });
              }
            }
          }
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Reject failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'REFINE_FIELD': {
      (async () => {
        try {
          const session = await tempSession.getSession(message.sessionId);
          if (!session) return;
          const field = session.fields.find(f => f.fieldId === message.fieldId);
          if (!field) return;

          const context = await contextBuilder.buildContext(field.detectedType, field.label || field.fieldId);
          const settings = await getModelSettings();
          const model = getModelForField(field.detectedType, settings.modelRouting);

          const userPrompt = `--- PROVIDED DOCUMENTS ---
${context}
--------------------------

Form Question / Field Label: "${field.label}"
Previous AI Answer: "${field.generatedValue}"

USER FEEDBACK: "${message.feedback}"

Based on the provided documents and the USER FEEDBACK, please rewrite the answer.
Provide ONLY the final rewritten text that should be typed into the form field:`;

          const rawResponse = await ollamaClient.chat([
            { role: 'system', content: 'You are an AI assistant refining a form field answer based on explicit user feedback. Follow the user feedback precisely. Provide only the final string output.' },
            { role: 'user', content: userPrompt }
          ], { model, temperature: settings.temperature });

          const value = ollamaClient.extractCleanAnswer(rawResponse);
          await tempSession.updateFieldValue(message.sessionId, field.fieldId, value);
          
          const updatedSession = await tempSession.getSession(message.sessionId);
          const updatedField = updatedSession.fields.find(f => f.fieldId === field.fieldId);
          broadcastMessage({ action: 'FIELD_READY', sessionId: message.sessionId, field: updatedField });
          
          const auditResult = await auditEngine.auditField(value, field.detectedType, field.label, context);
          await tempSession.updateFieldAudit(message.sessionId, field.fieldId, auditResult.status, auditResult.note);
          
          broadcastMessage({
            action: 'AUDIT_READY',
            sessionId: message.sessionId,
            fieldId: field.fieldId,
            auditStatus: auditResult.status,
            auditNote: auditResult.note
          });
          
          // Learn from input: save the refined value into custom preferences ONLY if it's a short field
          // Long fields (like cover letters) are too context-dependent to reuse broadly.
          if (value && value.length < 100) {
            const currentSettings = await chrome.storage.local.get('settings');
            const prefs = currentSettings.settings?.fieldPreferences || {};
            if (!prefs.custom) prefs.custom = {};
            prefs.custom[field.label || field.fieldId] = value;
            await chrome.storage.local.set({ settings: { ...currentSettings.settings, fieldPreferences: prefs } });
          }
          
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Refinement failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'EDIT_FIELD': {
      (async () => {
        try {
          await tempSession.editField(message.sessionId, message.fieldId, message.newValue);
          const session = await tempSession.getSession(message.sessionId);
          const field = session.fields.find(f => f.fieldId === message.fieldId);
          
          const auditResult = await auditEngine.auditField(message.newValue, field.detectedType, field.label);
          await tempSession.updateFieldAudit(message.sessionId, message.fieldId, auditResult.status, auditResult.note);
          broadcastMessage({
            action: 'AUDIT_READY',
            sessionId: message.sessionId,
            fieldId: message.fieldId,
            auditStatus: auditResult.status,
            auditNote: auditResult.note
          });

          // Learn from input: save the manually edited value into custom preferences ONLY if it's a short field
          if (message.newValue && message.newValue.length < 100) {
            const currentSettings = await chrome.storage.local.get('settings');
            const prefs = currentSettings.settings?.fieldPreferences || {};
            if (!prefs.custom) prefs.custom = {};
            prefs.custom[field.label || field.fieldId] = message.newValue;
            await chrome.storage.local.set({ settings: { ...currentSettings.settings, fieldPreferences: prefs } });
          }
          
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Re-audit failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'FETCH_GITHUB': {
      (async () => {
        try {
          // Get credentials from message or fall back to saved credentials
          let username = message.username;
          let token = message.token;
          if (!username) {
            const saved = await chrome.storage.local.get(['gh_user', 'gh_token']);
            username = saved.gh_user;
            token = saved.gh_token || token;
          }
          if (!username) {
            broadcastMessage({ action: 'ERROR', message: 'No GitHub username provided. Please enter a username in the GitHub tab.' });
            return;
          }
          
          broadcastMessage({ action: 'GITHUB_PROGRESS', current: 0, total: 1, repoName: 'Connecting...' });
          const ghClient = new GitHubClient(username, token);
          const repos = await ghClient.fetchRepos();
          const total = repos.length;
          
          if (total === 0) {
            broadcastMessage({ action: 'ERROR', message: `No public repos found for @${username}. Check the username is correct.` });
            broadcastMessage({ action: 'GITHUB_COMPLETE', repos: [] });
            return;
          }

          let current = 0;
          const enrichedRepos = [];
          
          for (const repo of repos) {
            current++;
            broadcastMessage({ action: 'GITHUB_PROGRESS', current, total, repoName: repo.name });
            
            const isStale = await memoryManager.isStale('github', repo.name, memoryManager.computeHash(repo.updated_at || ''));
            
            let readme = '';
            let languages = {};
            let sourceCode = '';
            try {
              readme = await ghClient.fetchReadme(repo.name);
              languages = await ghClient.fetchLanguages(repo.name);
              
              if (isStale && token && repo.default_branch) {
                sourceCode = await ghClient.fetchSourceCode(repo.name, repo.default_branch);
              }
            } catch (fetchErr) {
              console.warn(`Failed to fetch details for ${repo.name}:`, fetchErr);
            }
            
            const enrichedRepo = {
              name: repo.name,
              description: repo.description || '',
              url: repo.html_url || '',
              language: repo.language || '',
              topics: repo.topics || [],
              updated_at: repo.updated_at || '',
              readme,
              languages,
              readmeContent: readme,
              languageStats: languages,
              sourceCode
            };
            enrichedRepos.push(enrichedRepo);
            
            if (isStale) {
              const summary = await aiSummarizer.summarizeRepo(enrichedRepo);
              await memoryManager.updateEntry('github', repo.name, {
                summary,
                lastScanned: new Date().toISOString(),
                contentHash: memoryManager.computeHash(repo.updated_at || '')
              });
            }
          }
          
          broadcastMessage({ action: 'GITHUB_COMPLETE', repos: enrichedRepos });
        } catch (err) {
          console.error('GitHub fetch failed:', err);
          broadcastMessage({ action: 'ERROR', message: `GitHub fetch failed: ${err.message}` });
          broadcastMessage({ action: 'GITHUB_COMPLETE', repos: [] });
        }
      })();
      break;
    }

    case 'SCAN_LOCAL': {
      (async () => {
        try {
          const projectData = message.projectData || message.data;
          if (!projectData || !projectData.name) {
            broadcastMessage({ action: 'ERROR', message: 'No project data received. Please select a folder.' });
            return;
          }
          
          broadcastMessage({ 
            action: 'SCAN_PROGRESS', 
            projectName: projectData.name, 
            step: 'hashing', 
            detail: `Computing content hash for ${projectData.name}...` 
          });
          
          const hash = memoryManager.computeHash(JSON.stringify(projectData));
          const isStale = await memoryManager.isStale('local', projectData.name, hash);
          
          if (isStale) {
            broadcastMessage({ 
              action: 'SCAN_PROGRESS', 
              projectName: projectData.name, 
              step: 'ai_summarizing', 
              detail: `Sending ${projectData.name} to Ollama for AI summarization (this may take 15-30s)...` 
            });
            
            const summary = await aiSummarizer.summarizeLocalProject(projectData);
            
            broadcastMessage({ 
              action: 'SCAN_PROGRESS', 
              projectName: projectData.name, 
              step: 'saving', 
              detail: `Saving AI summary for ${projectData.name} to memory...` 
            });
            
            await memoryManager.updateEntry('local', projectData.name, {
              summary,
              lastScanned: new Date().toISOString(),
              contentHash: hash
            });
          } else {
            broadcastMessage({ 
              action: 'SCAN_PROGRESS', 
              projectName: projectData.name, 
              step: 'cached', 
              detail: `${projectData.name} already up-to-date in memory, skipping.` 
            });
          }
          broadcastMessage({ action: 'SCAN_COMPLETE', project: projectData });
        } catch (err) {
          console.error('Local scan failed:', err);
          broadcastMessage({ action: 'ERROR', message: `Local scan of ${(message.projectData || message.data)?.name || 'project'} failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'RUN_AUDIT': {
      (async () => {
        try {
          const findings = await auditEngine.runFullAudit();
          await memoryManager.appendAuditFindings(findings);
          broadcastMessage({ action: 'AUDIT_COMPLETE', findings });
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Audit failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'SAVE_PROFILE': {
      (async () => {
        try {
          const content = message.content || message.profile || '';
          await memoryManager.saveProfile(content);
          broadcastMessage({ action: 'PROFILE_LOADED', content });
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Save failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'LOAD_PROFILE': {
      (async () => {
        try {
          const content = await memoryManager.loadProfile();
          broadcastMessage({ action: 'PROFILE_LOADED', content: content || '' });
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Load profile failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'LOAD_MEMORY': {
      (async () => {
        try {
          const content = await memoryManager.loadMemory();
          broadcastMessage({ action: 'MEMORY_LOADED', content: content || '' });
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Load memory failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'FORCE_REFRESH': {
      (async () => {
        try {
          if (message.entryType === 'all') {
            await memoryManager.clearMemory();
          } else {
            await memoryManager.removeEntry(message.entryType, message.entryId);
          }
          const content = await memoryManager.loadMemory();
          broadcastMessage({ action: 'MEMORY_LOADED', content: content || '' });
        } catch (err) {
          broadcastMessage({ action: 'ERROR', message: `Refresh failed: ${err.message}` });
        }
      })();
      break;
    }

    case 'CHECK_OLLAMA': {
      (async () => {
        try {
          const available = await ollamaClient.isAvailable();
          let models = [];
          if (available) {
            models = await ollamaClient.listModels();
          }
          const payload = { available, connected: available, status: available ? 'ok' : 'error', models };
          broadcastMessage({ action: 'OLLAMA_STATUS', ...payload });
          sendResponse(payload);
        } catch (err) {
          const payload = { available: false, connected: false, status: 'error', models: [] };
          broadcastMessage({ action: 'OLLAMA_STATUS', ...payload });
          sendResponse(payload);
        }
      })();
      return true; // keep channel open for async response
    }

    case 'EXPORT_MEMORY': {
      (async () => {
        try {
          const data = await memoryManager.exportMemory();
          sendResponse(data);
        } catch (err) {
          sendResponse({ profile: '', memory: '' });
        }
      })();
      return true; // keep message channel open for async response
    }

    case 'GENERATE_RESUME': {
      (async () => {
        try {
          const jobContext = message.jobContext || '';
          if (!jobContext) {
            sendResponse({ error: 'No job context provided' });
            return;
          }
          
          const profile = await memoryManager.loadProfile();
          const memory = await memoryManager.loadMemory();
          const settings = await getModelSettings();
          
          const systemPrompt = `You are an expert technical recruiter and resume writer. 
Your task is to generate a highly targeted Markdown resume tailored SPECIFICALLY to the provided Job Description.
Use ONLY the facts from the User Profile and AI Research. DO NOT hallucinate.
Optimize the bullet points to highlight the skills and experiences most relevant to the job.
Format clearly using standard Markdown (Headers, bullet points).`;

          const userPrompt = `--- USER PROFILE ---
${profile}

--- AI RESEARCH (Project Summaries) ---
${memory}

--- TARGET JOB DESCRIPTION ---
${jobContext}

Generate the targeted Markdown resume now:`;

          const rawResponse = await ollamaClient.chat([
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ], { model: settings.modelRouting.complex || settings.defaultModel, temperature: 0.4 });
          
          const resume = ollamaClient.extractCleanAnswer(rawResponse);
          sendResponse({ resume });
        } catch (err) {
          console.error('Resume generation failed:', err);
          sendResponse({ error: `Resume generation failed: ${err.message}` });
        }
      })();
      return true;
    }

    case 'PARSE_PDF': {
      // PDF parsing happens in the sidepanel context where PDF.js can run
      // This is a fallback that acknowledges the data was received
      broadcastMessage({ action: 'PDF_PARSED', content: 'PDF parsing should be done in sidepanel context where PDF.js is available.' });
      break;
    }
  }
});
