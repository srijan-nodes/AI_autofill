/**
 * Summarizes entities using AI.
 */
export class AISummarizer {
  constructor(ollamaClient) {
    this.ollama = ollamaClient;
  }

  async summarizeRepo(repoData) {
    const readme = repoData.readmeContent || repoData.readme || '';
    const languages = repoData.languageStats || repoData.languages || {};
    const description = repoData.description || 'N/A';
    const topics = repoData.topics || [];
    const sourceCode = repoData.sourceCode || '';

    let prompt = `
Summarize this GitHub repository as a professional markdown section for a developer's portfolio.
Name: ${repoData.name}
Description: ${description}
Languages: ${JSON.stringify(languages)}
Topics: ${topics.join(', ')}

README snippet:
${readme.substring(0, 1200)}
`;

    if (sourceCode) {
      prompt += `
Source Code Snippets for Review:
${sourceCode}
`;
    }

    prompt += `
Please output clean Markdown with:
- **Description**: 1-2 sentence overview
- **Tech Stack**: Key languages/tools used
- **Key Features**: Bullet points of main features
- **Code Review**: Brief analysis of the code quality, patterns used, or interesting technical implementation details found in the source snippets (if any).
    `.trim();

    try {
      const response = await this.ollama.chat([{ role: 'user', content: prompt }], { temperature: 0.3 });
      return this.ollama.extractCleanAnswer(response);
    } catch (e) {
      console.error('Error summarizing repo:', e);
      return `### ${repoData.name}\n- **Description**: ${description}\n- **Languages**: ${Object.keys(languages).join(', ') || 'N/A'}`;
    }
  }

  async summarizeLocalProject(projectData) {
    const readme = projectData.readmeContent || projectData.readme || '';
    const files = projectData.files || [];
    const deps = projectData.dependencies || {};
    const sourceCode = projectData.sourceCode || '';

    let prompt = `
Summarize this local coding project for a resume/portfolio and provide a brief code review.
Name: ${projectData.name}
Files detected: ${files.slice(0, 20).join(', ')}

README snippet:
${readme.substring(0, 1200)}

Dependencies:
${JSON.stringify(deps)}
`;

    if (sourceCode) {
      prompt += `
Source Code Snippets for Review:
${sourceCode}
`;
    }

    prompt += `
Output structured markdown with:
- **Project Overview**: What the project does based on README and files
- **Tech Stack**: Detected languages and dependencies
- **Code Review / Architecture**: Brief analysis of the code quality, patterns used, or interesting technical implementation details found in the source snippets (if any).
    `.trim();

    try {
      const response = await this.ollama.chat([{ role: 'user', content: prompt }], { temperature: 0.3 });
      return this.ollama.extractCleanAnswer(response);
    } catch (e) {
      console.error('Error summarizing local project:', e);
      return `### ${projectData.name}\n- **Files**: ${files.slice(0, 5).join(', ')}`;
    }
  }
}
