/**
 * Detects form fields for autofill.
 */

const FIELD_PATTERNS = {
  firstName: /first.*name|fname/i,
  lastName: /last.*name|lname/i,
  fullName: /full.*name|name/i,
  email: /e-?mail/i,
  phone: /phone|mobile|cell|contact.*number/i,
  linkedin: /linkedin/i,
  github: /github/i,
  portfolio: /portfolio|website|url/i,
  location: /location|city|address|country/i,
  workAuth: /authorized.*work|visa|sponsorship|citizenship/i,
  salary: /salary|compensation|expected.*pay/i,
  coverLetter: /cover.*letter|additional.*info/i,
  experience: /experience|history/i,
  education: /education|degree|university/i,
  skills: /skills|technologies/i,
  company: /company|employer/i,
  jobTitle: /title|role/i,
  startDate: /start.*date/i,
  endDate: /end.*date/i,
  gender: /gender|sex/i,
  ethnicity: /race|ethnicity/i,
  veteranStatus: /veteran/i,
  disability: /disability/i
};

export function generateUniqueSelector(element) {
  if (element.id) return `#${CSS.escape(element.id)}`;
  if (element.name) return `[name="${CSS.escape(element.name)}"]`;
  
  let path = [];
  let current = element;
  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let selector = current.nodeName.toLowerCase();
    if (current.className && typeof current.className === 'string') {
      const classes = current.className.split(/\s+/).filter(Boolean);
      if (classes.length > 0) {
        selector += `.${classes[0]}`;
      }
    }
    const siblings = Array.from(current.parentNode?.children || []).filter(e => e.nodeName === current.nodeName);
    if (siblings.length > 1) {
      const index = siblings.indexOf(current) + 1;
      selector += `:nth-of-type(${index})`;
    }
    path.unshift(selector);
    current = current.parentNode;
    if (current.nodeName.toLowerCase() === 'body') break;
  }
  return path.join(' > ');
}

export function classifyField(element) {
  const hints = [
    element.autocomplete || '',
    element.name || '',
    element.id || '',
    element.getAttribute('aria-label') || '',
    element.placeholder || ''
  ].join(' ').toLowerCase();

  // label text
  let labelText = '';
  if (element.labels && element.labels.length > 0) {
    labelText = Array.from(element.labels).map(l => l.innerText).join(' ').toLowerCase();
  }

  const combinedText = `${hints} ${labelText}`;

  let bestType = 'unknown';
  let bestScore = 0;

  for (const [type, pattern] of Object.entries(FIELD_PATTERNS)) {
    let score = 0;
    if (pattern.test(element.autocomplete)) score += 5;
    if (pattern.test(element.name) || pattern.test(element.id)) score += 4;
    if (pattern.test(element.getAttribute('aria-label'))) score += 3;
    if (pattern.test(element.placeholder)) score += 2;
    if (pattern.test(labelText)) score += 3;
    
    if (score > bestScore) {
      bestScore = score;
      bestType = type;
    }
  }
  
  if (bestScore === 0 && (element.type === 'text' || element.tagName === 'TEXTAREA')) {
    bestType = 'freeText';
  }

  let options = [];
  if (element.tagName === 'SELECT') {
    options = Array.from(element.options).map(o => ({ value: o.value, text: o.innerText }));
  }

  return {
    fieldId: 'f_' + Math.random().toString(36).substr(2, 9),
    domSelector: generateUniqueSelector(element),
    detectedType: bestType,
    label: labelText || element.placeholder || element.name || 'Unknown Field',
    inputType: element.type || element.tagName.toLowerCase(),
    confidence: bestScore,
    options
  };
}

export function detectFormFields(document) {
  const elements = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select, [contenteditable="true"]');
  const fields = [];
  
  elements.forEach(el => {
    fields.push(classifyField(el));
  });
  
  return fields;
}
