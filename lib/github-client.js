/**
 * Client to interact with GitHub API.
 */
export class GitHubClient {
  /**
   * @param {string} username GitHub username.
   * @param {string|null} token GitHub Personal Access Token.
   */
  constructor(username, token = null) {
    this.username = username;
    this.token = token;
    this.baseUrl = 'https://api.github.com';
  }

  /**
   * @param {string} accept Accept header value.
   * @returns {Object} Headers object.
   */
  _getHeaders(accept = 'application/vnd.github.v3+json') {
    const headers = {
      'Accept': accept,
      'User-Agent': 'AI-Job-Autofill-Extension'
    };
    if (this.token) {
      headers['Authorization'] = `token ${this.token}`;
    }
    return headers;
  }

  /**
   * Fetches user's repositories.
   * @returns {Promise<Array>} Array of repo objects.
   */
  async fetchRepos() {
    if (!this.username) return [];
    try {
      const response = await fetch(`${this.baseUrl}/users/${this.username}/repos?type=owner&sort=updated&per_page=100`, {
        headers: this._getHeaders()
      });
      if (response.status === 403 || response.status === 429) {
        throw new Error('GitHub API rate limit exceeded! Please add a Personal Access Token in the GitHub tab.');
      }
      if (response.status === 404) {
        throw new Error(`GitHub user @${this.username} not found.`);
      }
      if (!response.ok) throw new Error(`GitHub API error: ${response.status}`);
      return await response.json();
    } catch (e) {
      console.error('fetchRepos error:', e);
      throw e; // Bubble up the error so it's caught in the service worker
    }
  }

  /**
   * Fetches raw README for a given repo.
   * @param {string} repoName Repository name.
   * @returns {Promise<string>} README markdown.
   */
  async fetchReadme(repoName) {
    try {
      const response = await fetch(`${this.baseUrl}/repos/${this.username}/${repoName}/readme`, {
        headers: this._getHeaders('application/vnd.github.raw')
      });
      if (response.status === 404) return '';
      if (!response.ok) throw new Error(`GitHub API error: ${response.status}`);
      return await response.text();
    } catch (e) {
      console.error('fetchReadme error:', e);
      return '';
    }
  }

  /**
   * Fetches language statistics for a given repo.
   * @param {string} repoName Repository name.
   * @returns {Promise<Object>} Language map.
   */
  async fetchLanguages(repoName) {
    try {
      const response = await fetch(`${this.baseUrl}/repos/${this.username}/${repoName}/languages`, {
        headers: this._getHeaders()
      });
      if (!response.ok) throw new Error(`GitHub API error: ${response.status}`);
      return await response.json();
    } catch (e) {
      console.error('fetchLanguages error:', e);
      return {};
    }
  }

  /**
   * Fetches a sample of source code files for AI code review (Requires Token).
   * @param {string} repoName Repository name.
   * @param {string} defaultBranch Default branch name (e.g., 'main' or 'master').
   * @returns {Promise<string>} Source code snippets.
   */
  async fetchSourceCode(repoName, defaultBranch) {
    if (!this.token || !defaultBranch) return '';
    try {
      // 1. Get the repository file tree
      const treeRes = await fetch(`${this.baseUrl}/repos/${this.username}/${repoName}/git/trees/${defaultBranch}?recursive=1`, {
        headers: this._getHeaders()
      });
      if (!treeRes.ok) return '';
      const treeData = await treeRes.json();
      
      const CODE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.c', '.cpp', '.h', '.hpp', '.cs', '.go', '.rs', '.php', '.rb', '.html', '.css'];
      
      // 2. Filter valid code files
      const codeFiles = (treeData.tree || []).filter(f => 
        f.type === 'blob' && 
        f.size < 50000 && // Under 50KB
        CODE_EXTENSIONS.some(ext => f.path.toLowerCase().endsWith(ext)) &&
        !f.path.toLowerCase().includes('.min.') &&
        !f.path.toLowerCase().includes('-min.')
      );
      
      // 3. Take up to 3 files to keep under rate limits & prompt payload limits
      const selectedFiles = codeFiles.slice(0, 3);
      let sourceCode = '';
      
      // 4. Fetch raw blob content
      for (const file of selectedFiles) {
        const blobRes = await fetch(`${this.baseUrl}/repos/${this.username}/${repoName}/git/blobs/${file.sha}`, {
          headers: this._getHeaders()
        });
        if (blobRes.ok) {
          const blobData = await blobRes.json();
          if (blobData.encoding === 'base64') {
            const decoded = atob(blobData.content);
            sourceCode += `\n--- File: ${file.path} ---\n${decoded.substring(0, 5000)}\n`;
          }
        }
      }
      return sourceCode;
    } catch (e) {
      console.warn(`Error fetching source code for ${repoName}:`, e);
      return '';
    }
  }

  /**
   * Builds an enriched portfolio of repos with readmes and languages.
   * @returns {Promise<Array>}
   */
  async buildPortfolio() {
    const repos = await this.fetchRepos();
    const portfolio = [];
    
    for (const repo of repos) {
      const [readme, languages] = await Promise.all([
        this.fetchReadme(repo.name),
        this.fetchLanguages(repo.name)
      ]);
      
      portfolio.push({
        ...repo,
        readmeContent: readme,
        languageStats: languages
      });
    }
    return portfolio;
  }
}
