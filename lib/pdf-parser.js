if (typeof window !== 'undefined' && window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = '/lib/pdf.worker.min.js';
}

/**
 * Extracts text from PDF array buffer.
 * @param {ArrayBuffer} arrayBuffer 
 * @returns {Promise<string>}
 */
export async function parsePDF(arrayBuffer) {
  if (typeof window === 'undefined' || !window.pdfjsLib) {
    return 'Error: PDF.js is not loaded.';
  }

  try {
    const loadingTask = window.pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;
    let fullText = '';

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const strings = textContent.items.map(item => item.str);
      // Rough paragraph merging
      fullText += strings.join(' ') + '\n\n';
    }

    return fullText;
  } catch (e) {
    console.error('PDF parsing error:', e);
    return `Error parsing PDF: ${e.message}`;
  }
}

/**
 * Converts basic extracted PDF text to markdown heuristics.
 * @param {string} text 
 * @returns {string} Markdown text.
 */
export function pdfToMarkdown(text) {
  const lines = text.split('\n');
  const markdownLines = lines.map(line => {
    const trimmed = line.trim();
    if (!trimmed) return '';

    // Heuristics: if line is short and all uppercase, make it an h2
    if (trimmed.length < 50 && trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed)) {
      return `## ${trimmed}`;
    }
    
    // Check for bullet points
    if (trimmed.startsWith('•') || trimmed.startsWith('- ')) {
      return trimmed; // keep as bullet
    }

    return trimmed;
  });

  return markdownLines.join('\n').replace(/\n{3,}/g, '\n\n');
}
