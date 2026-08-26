(function() {
  // ============================================================
  // FIELD PATTERNS — regex patterns for classifying form fields
  // ============================================================
  const FIELD_PATTERNS = {
    firstName: /first.*name/i,
    lastName: /last.*name/i,
    fullName: /full.*name|name/i,
    email: /email/i,
    phone: /phone|mobile/i,
    linkedin: /linkedin/i,
    github: /github/i,
    portfolio: /portfolio|website/i,
    location: /location|city|address|country/i,
    workAuth: /authorization|sponsorship|visa/i,
    salary: /salary|compensation|pay/i,
    coverLetter: /cover.*letter/i,
    experience: /experience|years/i,
    education: /education|university|college|degree/i,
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

  // ============================================================
  // DEEP QUERY — traverses Shadow DOM boundaries
  // ============================================================
  function deepQuerySelectorAll(root, selector) {
    const results = [];
    try {
      results.push(...root.querySelectorAll(selector));
    } catch (e) {}

    // Walk all elements looking for shadow roots
    const walkShadows = (node) => {
      if (!node) return;
      // Check this element's shadow root
      if (node.shadowRoot) {
        try {
          results.push(...node.shadowRoot.querySelectorAll(selector));
        } catch (e) {}
        // Recurse into shadow root children
        node.shadowRoot.querySelectorAll('*').forEach(walkShadows);
      }
    };

    try {
      root.querySelectorAll('*').forEach(walkShadows);
    } catch (e) {}

    return results;
  }

  // ============================================================
  // SELECTOR GENERATION — robust, stable CSS selectors
  // ============================================================
  function generateSelector(el) {
    // 1. ID-based (most stable)
    if (el.id) return `#${CSS.escape(el.id)}`;

    // 2. name attribute (very reliable for form fields)
    if (el.name) return `${el.tagName.toLowerCase()}[name="${CSS.escape(el.name)}"]`;

    // 3. data-* attributes (common in modern frameworks)
    for (const attr of el.attributes) {
      if (attr.name.startsWith('data-') && attr.value && attr.name !== 'data-reactid') {
        const selector = `${el.tagName.toLowerCase()}[${attr.name}="${CSS.escape(attr.value)}"]`;
        try {
          if (document.querySelectorAll(selector).length === 1) return selector;
        } catch (e) {}
      }
    }

    // 4. aria-label (unique accessible labels)
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) {
      const selector = `${el.tagName.toLowerCase()}[aria-label="${CSS.escape(ariaLabel)}"]`;
      try {
        if (document.querySelectorAll(selector).length === 1) return selector;
      } catch (e) {}
    }

    // 5. Placeholder (often unique for inputs)
    if (el.placeholder) {
      const selector = `${el.tagName.toLowerCase()}[placeholder="${CSS.escape(el.placeholder)}"]`;
      try {
        if (document.querySelectorAll(selector).length === 1) return selector;
      } catch (e) {}
    }

    // 6. Fallback: DOM path with nth-of-type
    let path = [];
    let current = el;
    while (current && current.nodeType === Node.ELEMENT_NODE) {
      let selector = current.nodeName.toLowerCase();
      if (current.id) {
        selector = `#${CSS.escape(current.id)}`;
        path.unshift(selector);
        break;
      } else {
        let sibling = current;
        let nth = 1;
        while (sibling = sibling.previousElementSibling) {
          if (sibling.nodeName.toLowerCase() === current.nodeName.toLowerCase()) nth++;
        }
        if (nth !== 1) selector += `:nth-of-type(${nth})`;
      }
      path.unshift(selector);
      current = current.parentNode;
      if (current === document.body || current === document.documentElement) break;
    }
    return path.join(' > ');
  }

  // ============================================================
  // LABEL EXTRACTION — robust multi-strategy label detection
  // ============================================================
  function getRobustLabel(el) {
    try {
      // 1. Explicit label via for attribute
      if (el.id) {
        try {
          const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
          if (label) return label.innerText.trim();
        } catch (e) {}
      }
      // 2. Wrapping label
      const parentLabel = el.closest('label');
      if (parentLabel) {
        const clone = parentLabel.cloneNode(true);
        clone.querySelectorAll('input, select, textarea').forEach(i => i.remove());
        return clone.innerText.trim();
      }
      // 3. aria-labelledby
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const ids = labelledBy.split(/\s+/);
        let text = '';
        ids.forEach(id => {
          const labelEl = document.getElementById(id);
          if (labelEl) text += labelEl.innerText.trim() + ' ';
        });
        if (text.trim()) return text.trim();
      }
      // 4. aria-label
      if (el.getAttribute('aria-label')) return el.getAttribute('aria-label').trim();
      // 5. placeholder
      if (el.placeholder) return el.placeholder.trim();

      // 6. Robust DOM Tree Walk — look at preceding siblings and parent text
      let current = el;
      let labelCandidate = '';
      
      for (let i = 0; i < 5; i++) {
        if (!current || !current.parentElement) break;
        
        let sibling = current.previousElementSibling;
        while (sibling) {
          const text = (sibling.innerText || sibling.textContent || '').trim();
          if (text && text.length > 2 && !['SCRIPT', 'STYLE'].includes(sibling.tagName)) {
            labelCandidate = text + ' ' + labelCandidate;
          }
          sibling = sibling.previousElementSibling;
        }
        
        if (labelCandidate.trim().length > 10) break;
        current = current.parentElement;
      }

      if (labelCandidate.trim()) return labelCandidate.trim().substring(0, 250);
      
      return el.name || '';
    } catch (e) {
      console.warn('getRobustLabel error:', e);
      return el.name || '';
    }
  }

  // ============================================================
  // FIELD CLASSIFICATION
  // ============================================================
  function classifyField(context) {
    let bestMatch = 'unknown';
    let highestScore = 0;
    
    for (const [type, pattern] of Object.entries(FIELD_PATTERNS)) {
      let score = 0;
      if (context.autocomplete && pattern.test(context.autocomplete)) score += 10;
      if (context.name && pattern.test(context.name)) score += 8;
      if (context.id && pattern.test(context.id)) score += 8;
      if (context.ariaLabel && pattern.test(context.ariaLabel)) score += 6;
      if (context.placeholder && pattern.test(context.placeholder)) score += 5;
      if (context.labelText && pattern.test(context.labelText)) score += 7;
      if (context.nearbyText && pattern.test(context.nearbyText)) score += 3;
      
      if (score > highestScore && score > 0) {
        highestScore = score;
        bestMatch = type;
      }
    }
    
    if (bestMatch === 'unknown' && (context.tagName === 'TEXTAREA' || context.contentEditable)) {
      bestMatch = 'freeText';
    }
    return bestMatch;
  }

  // ============================================================
  // PAGE SCANNING — with Shadow DOM support
  // ============================================================
  const FORM_SELECTOR = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="file"]), textarea, select, [contenteditable="true"]';

  function scanPage(ignoredFields = []) {
    // Use deep query to also find fields inside Shadow DOM
    const inputs = deepQuerySelectorAll(document, FORM_SELECTOR);
    const fields = [];
    const processedRadios = new Set();
    const seen = new Set();
    
    inputs.forEach((el, index) => {
      // Skip invisible elements
      try {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || el.offsetParent === null) return;
      } catch (e) { return; }

      // De-duplicate (in case deep query finds the same element twice)
      const dedupeKey = generateSelector(el);
      if (seen.has(dedupeKey)) return;
      
      // Skip ignored fields
      if (ignoredFields.includes(dedupeKey)) return;
      
      seen.add(dedupeKey);
      
      let ariaLabelledByText = '';
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        const labelEl = document.getElementById(labelledBy);
        if (labelEl) ariaLabelledByText = labelEl.innerText.trim();
      }

      let rawLabel = getRobustLabel(el);
      let selector = generateSelector(el);
      let options = null;

      if (el.type === 'radio' && el.name) {
        if (processedRadios.has(el.name)) return;
        processedRadios.add(el.name);
        
        const groupEls = document.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`);
        options = Array.from(groupEls).map(radio => ({
          value: radio.value,
          text: getRobustLabel(radio)
        }));
        
        const fieldset = el.closest('fieldset');
        if (fieldset) {
          const legend = fieldset.querySelector('legend');
          if (legend) rawLabel = legend.innerText.trim();
        }
        if (!rawLabel || rawLabel === options[0].text) {
          rawLabel = getRobustLabel(el.parentElement) || getRobustLabel(el);
        }
        selector = `input[type="radio"][name="${CSS.escape(el.name)}"]`;
      } else if (el.tagName === 'SELECT') {
        options = Array.from(el.options).map(o => ({ value: o.value, text: o.text }));
      }

      const context = {
        tagName: el.tagName,
        name: el.name || '',
        id: el.id || '',
        type: el.type || '',
        autocomplete: el.getAttribute('autocomplete') || '',
        placeholder: el.getAttribute('placeholder') || '',
        ariaLabel: el.getAttribute('aria-label') || ariaLabelledByText,
        labelText: rawLabel,
        nearbyText: rawLabel,
        contentEditable: el.getAttribute('contenteditable') === 'true'
      };
      
      const detectedType = classifyField(context);
      
      const fieldData = {
        fieldId: `field_${index}_${Date.now()}`,
        domSelector: selector,
        detectedType,
        label: rawLabel,
        context
      };
      
      if (options) fieldData.options = options;
      
      fields.push(fieldData);
    });
    
    chrome.runtime.sendMessage({ action: 'FIELDS_DETECTED', fields });
  }

  // ============================================================
  // ROBUST FIELD FILLING — works with React, Angular, Vue, etc.
  // ============================================================
  function setNativeValue(el, value) {
    // Use the native setter to bypass framework getters/setters
    const tagName = el.tagName;
    let proto;
    if (tagName === 'INPUT') proto = window.HTMLInputElement.prototype;
    else if (tagName === 'TEXTAREA') proto = window.HTMLTextAreaElement.prototype;
    else return false;

    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) {
      descriptor.set.call(el, value);
      return true;
    }
    el.value = value;
    return true;
  }

  function dispatchInputEvents(el, value) {
    // Focus the element
    el.focus();
    el.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    // Set the value via native setter
    setNativeValue(el, value);

    // Dispatch InputEvent (required by React 16+, Angular, Vue)
    el.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: value
    }));

    // Dispatch change event
    el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));

    // Dispatch keyboard events to trigger any keydown/keyup listeners
    el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Unidentified', keyCode: 229 }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Unidentified', keyCode: 229 }));

    // Blur
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
  }

  function fillField(selector, value, fieldType) {
    try {
      // Try document first, then deep query for Shadow DOM elements
      let el = document.querySelector(selector);
      if (!el) {
        const deepResults = deepQuerySelectorAll(document, selector);
        el = deepResults.length > 0 ? deepResults[0] : null;
      }
      if (!el) throw new Error('Element not found: ' + selector);
      
      if (el.tagName === 'INPUT' && el.type === 'radio') {
        // Radio buttons: find the matching option and click it
        let groupEls = document.querySelectorAll(selector);
        if (groupEls.length === 0) {
          groupEls = deepQuerySelectorAll(document, selector);
        }
        for (const radio of groupEls) {
          if (radio.value === value || getRobustLabel(radio).toLowerCase().includes(value.toLowerCase())) {
            radio.focus();
            radio.click();
            radio.dispatchEvent(new Event('change', { bubbles: true }));
            break;
          }
        }
      } else if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (el.type === 'checkbox') {
          const shouldCheck = (value === true || value === 'true' || value === el.value);
          if (el.checked !== shouldCheck) {
            el.click();
          }
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          dispatchInputEvents(el, value);
        }
      } else if (el.tagName === 'SELECT') {
        let matchedIndex = -1;
        const lowerValue = (value || '').toLowerCase();
        for (let i = 0; i < el.options.length; i++) {
          const optValue = el.options[i].value.toLowerCase();
          const optText = el.options[i].text.toLowerCase();
          if (optValue === lowerValue || optText === lowerValue || optText.includes(lowerValue) || optValue.includes(lowerValue)) {
            matchedIndex = i;
            break;
          }
        }
        if (matchedIndex !== -1) {
          el.selectedIndex = matchedIndex;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      } else if (el.getAttribute('contenteditable') === 'true') {
        el.focus();
        el.textContent = value;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
      }
      
      return true;
    } catch (e) {
      console.error('fillField error:', e);
      return false;
    }
  }

  // ============================================================
  // FIELD HIGHLIGHTING
  // ============================================================
  function highlightField(selector, status) {
    let el = document.querySelector(selector);
    if (!el) {
      const deepResults = deepQuerySelectorAll(document, selector);
      el = deepResults.length > 0 ? deepResults[0] : null;
    }
    if (!el) return;
    el.classList.remove('ai-autofill-pending', 'ai-autofill-approved', 'ai-autofill-rejected');
    if (status) {
      el.classList.add(`ai-autofill-${status}`);
    }
  }

  // ============================================================
  // MUTATION OBSERVER — detect dynamically-loaded forms
  // ============================================================
  let scanDebounceTimer = null;

  function setupMutationObserver() {
    const observer = new MutationObserver((mutations) => {
      let hasNewFormElements = false;
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          // Check if the added node itself is a form field
          if (node.matches && node.matches(FORM_SELECTOR)) {
            hasNewFormElements = true;
            break;
          }
          // Check if the added node contains form fields
          try {
            if (node.querySelector && node.querySelector(FORM_SELECTOR)) {
              hasNewFormElements = true;
              break;
            }
          } catch (e) {}
        }
        if (hasNewFormElements) break;
      }
      // Don't auto-scan; just log that new fields were detected.
      // The user triggers scanning explicitly via the popup/side panel.
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  // ============================================================
  // MESSAGE LISTENER — handles commands from the service worker
  // ============================================================
  if (!window.__aiAutofillInjected) {
    window.__aiAutofillInjected = true;

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      switch(message.action) {
        case 'PING':
          // Used by service worker to check if content script is loaded
          sendResponse({ status: 'alive' });
          return true;
        case 'SCAN_PAGE':
          scanPage(message.ignoredFields || []);
          break;
        case 'FILL_FIELD':
          const success = fillField(message.selector, message.value, message.fieldType);
          chrome.runtime.sendMessage({ action: 'FIELD_FILLED', fieldId: message.fieldId, success });
          break;
        case 'EXTRACT_PAGE_TEXT': {
          // Try to find a specific job description container first (common patterns)
          const jdSelectors = [
            '[data-test="JobDescription"]', '.job-description', '#job-description',
            '[class*="job-description"]', '[class*="JobDescription"]',
            'div[class*="description_"]', 'article'
          ];
          
          let main = null;
          for (const sel of jdSelectors) {
            const el = document.querySelector(sel);
            if (el && el.innerText.length > 200) {
              main = el;
              break;
            }
          }
          
          // Fallback to main or body if no specific container found
          if (!main) {
            main = document.querySelector('main') || document.querySelector('[role="main"]') || document.body;
          }
          
          let clone = main.cloneNode(true);
          
          // Remove noisy elements (navs, footers, sidebars, recommended jobs)
          const noisySelectors = [
            'script', 'style', 'nav', 'footer', 'header', 'aside',
            '[class*="sidebar"]', '[class*="recommendations"]', '[class*="similar"]',
            '[class*="sticky"]', 'form', 'iframe', 'noscript'
          ];
          clone.querySelectorAll(noisySelectors.join(', ')).forEach(el => el.remove());
          
          // Wrap clone in a div to avoid appending a body into a body
          const wrapper = document.createElement('div');
          wrapper.appendChild(clone);
          
          // Must not use display:none or visibility:hidden, otherwise innerText is empty
          wrapper.style.position = 'fixed';
          wrapper.style.left = '-9999px';
          wrapper.style.top = '0';
          wrapper.style.opacity = '0';
          wrapper.style.pointerEvents = 'none';
          
          document.body.appendChild(wrapper);
          
          let text = (wrapper.innerText || '').replace(/\s+/g, ' ').trim();
          
          document.body.removeChild(wrapper);
          
          sendResponse({ text: text.substring(0, 20000) }); // Limit to avoid huge payloads
          return true;
        }
        case 'HIGHLIGHT_FIELD':
          highlightField(message.selector, message.status);
          break;
      }
    });

    // Set up observer when DOM is ready
    if (document.body) {
      setupMutationObserver();
    } else {
      document.addEventListener('DOMContentLoaded', setupMutationObserver);
    }
  }
})();
