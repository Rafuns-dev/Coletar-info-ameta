import { renderAsync } from 'docx-preview';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { renderContractDocxUint8Array } from './contractDocx.ts';

const MAX_PDF_BYTES = 3 * 1024 * 1024;
const A4_WIDTH_PX = 794;

async function waitForImagesAndFonts(container: HTMLElement): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignora erro de fontes
    }
  }

  const images = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          const onDone = () => {
            img.removeEventListener('load', onDone);
            img.removeEventListener('error', onDone);
            resolve();
          };
          img.addEventListener('load', onDone);
          img.addEventListener('error', onDone);
        });
      }
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
        } catch {
          // imagem pode já estar decodificada ou sem decoder suportado
        }
      }
    })
  );
}

function patchFooterPageNumbers(sections: HTMLElement[]): void {
  const totalPages = sections.length;
  if (totalPages === 0) return;

  sections.forEach((section, index) => {
    const pageNumber = index + 1;
    const footer = section.querySelector('footer');
    if (!footer) return;

    const candidates = Array.from(footer.querySelectorAll('p, td, span'));
    for (const el of candidates) {
      const text = el.textContent ?? '';
      if (/P[aá]gina\s*\d*\s*de\s*\d*/i.test(text)) {
        // Se for container pai (<p> ou <td>) com spans internos, atualiza preservando o estilo do primeiro span
        if (el.tagName === 'P' || el.tagName === 'TD') {
          const firstSpan = el.querySelector('span');
          const styleAttr = firstSpan?.getAttribute('style') || '';
          const className = firstSpan?.getAttribute('class') || '';
          el.innerHTML = '';
          const span = document.createElement('span');
          if (styleAttr) span.setAttribute('style', styleAttr);
          if (className) span.setAttribute('class', className);
          span.textContent = `Página ${pageNumber} de ${totalPages}`;
          el.appendChild(span);
          break;
        }
      }
    }
  });
}

function buildPdfFromCanvases(canvases: HTMLCanvasElement[], quality: number): Blob {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidthMm = pdf.internal.pageSize.getWidth();
  const pageHeightMm = pdf.internal.pageSize.getHeight();

  canvases.forEach((canvas, idx) => {
    if (idx > 0) {
      pdf.addPage();
    }
    const imgData = canvas.toDataURL('image/jpeg', quality);
    pdf.addImage(imgData, 'JPEG', 0, 0, pageWidthMm, pageHeightMm, undefined, 'FAST');
  });

  return pdf.output('blob');
}

const PDF_RENDER_STYLE_ID = 'ameta-contract-pdf-render-fix';
const PDF_HOST_CLASS = 'ameta-contract-pdf-host';

function mountPdfRenderStyles(): HTMLStyleElement {
  const existing = document.getElementById(PDF_RENDER_STYLE_ID);
  if (existing) {
    existing.remove();
  }

  const style = document.createElement('style');
  style.id = PDF_RENDER_STYLE_ID;
  style.textContent = `
    /* html2canvas FontMetrics usa body > div > img inline para calcular baseline;
       o Preflight do Tailwind aplica img { display: block } globalmente, deslocando
       todo o texto para baixo e fazendo bordas cortarem as letras. */
    body > div:not(#root) img {
      display: inline !important;
      max-width: none !important;
    }

    .${PDF_HOST_CLASS} .docx,
    .${PDF_HOST_CLASS} .docx * {
      hyphens: none !important;
      -webkit-hyphens: none !important;
      word-break: normal !important;
    }

    .${PDF_HOST_CLASS} .docx img {
      display: inline-block !important;
      max-width: none !important;
    }

    .${PDF_HOST_CLASS} .docx p[style*="border-bottom"] {
      padding-bottom: 2.5pt !important;
    }
  `;
  document.head.appendChild(style);
  return style;
}

export async function renderContractPdf(
  templateBytes: ArrayBuffer | Uint8Array,
  fields: Record<string, string>
): Promise<Blob> {
  const filledDocxBytes = renderContractDocxUint8Array(templateBytes, fields);

  const styleEl = mountPdfRenderStyles();
  const container = document.createElement('div');
  container.className = PDF_HOST_CLASS;
  container.setAttribute('aria-hidden', 'true');
  container.style.position = 'fixed';
  container.style.left = '-12000px';
  container.style.top = '0';
  container.style.width = `${A4_WIDTH_PX}px`;
  container.style.backgroundColor = '#ffffff';
  container.style.pointerEvents = 'none';
  container.style.zIndex = '-1';
  document.body.appendChild(container);

  try {
    await renderAsync(filledDocxBytes, container, undefined, {
      className: 'docx',
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      experimental: true,
      renderHeaders: true,
      renderFooters: true,
      useBase64URL: true,
    });

    const wrapper = container.querySelector<HTMLElement>('.docx-wrapper');
    if (wrapper) {
      wrapper.style.background = '#ffffff';
      wrapper.style.padding = '0';
      wrapper.style.margin = '0';
    }

    const sections = Array.from(container.querySelectorAll<HTMLElement>('section.docx'));
    if (sections.length === 0) {
      throw new Error('Não foi possível renderizar as páginas do documento para PDF.');
    }

    sections.forEach((sec) => {
      sec.style.boxShadow = 'none';
      sec.style.margin = '0';
      sec.style.background = '#ffffff';
    });

    patchFooterPageNumbers(sections);
    await waitForImagesAndFonts(container);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );

    const canvases: HTMLCanvasElement[] = [];
    for (const sec of sections) {
      const canvas = await html2canvas(sec, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: sec.offsetWidth || A4_WIDTH_PX,
        height: sec.offsetHeight || Math.round(A4_WIDTH_PX * (297 / 210)),
      });
      canvases.push(canvas);
    }

    const qualitySteps = [0.92, 0.84, 0.76, 0.68];
    let finalBlob = buildPdfFromCanvases(canvases, qualitySteps[0]);
    for (let i = 1; i < qualitySteps.length && finalBlob.size > MAX_PDF_BYTES; i++) {
      finalBlob = buildPdfFromCanvases(canvases, qualitySteps[i]);
    }

    return finalBlob;
  } finally {
    container.remove();
    styleEl.remove();
  }
}
