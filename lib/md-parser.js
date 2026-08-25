/**
 * Parses markdown into structured sections.
 * @param {string} mdContent Markdown content.
 * @returns {Object} Parsed markdown structure.
 */
export function parseMarkdown(mdContent) {
  const sections = [];
  let currentSection = { heading: 'General', level: 0, content: [] };
  
  const lines = mdContent.split('\n');
  
  for (const line of lines) {
    const match = line.match(/^(#+)\s+(.*)/);
    if (match) {
      if (currentSection.content.length > 0 || currentSection.heading !== 'General') {
        currentSection.content = currentSection.content.join('\n').trim();
        sections.push(currentSection);
      }
      currentSection = {
        heading: match[2].trim(),
        level: match[1].length,
        content: []
      };
    } else {
      currentSection.content.push(line);
    }
  }
  
  currentSection.content = currentSection.content.join('\n').trim();
  sections.push(currentSection);
  
  return {
    sections,
    contactInfo: extractContactInfo(mdContent),
    rawText: mdContent
  };
}

/**
 * Extracts contact info using regex.
 * @param {string} text The text to parse.
 * @returns {Object} Extracted contact info.
 */
export function extractContactInfo(text) {
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const phoneRegex = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g;
  const urlRegex = /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)/g;
  
  const emails = text.match(emailRegex) || [];
  const phones = text.match(phoneRegex) || [];
  
  // Custom simple logic for linkedin/github
  const linkedin = text.match(/linkedin\.com\/in\/[a-zA-Z0-9_-]+/gi) || [];
  const github = text.match(/github\.com\/[a-zA-Z0-9_-]+/gi) || [];
  
  return {
    email: emails[0] || null,
    phone: phones[0] || null,
    github: github[0] || null,
    linkedin: linkedin[0] || null,
    portfolio: null
  };
}

/**
 * Finds a section by fuzzy name matching.
 * @param {Array} sections Parsed sections.
 * @param {string} name Target section name.
 * @returns {Object|null} Matching section.
 */
export function getSectionByName(sections, name) {
  const searchName = name.toLowerCase();
  return sections.find(s => s.heading.toLowerCase().includes(searchName)) || null;
}
