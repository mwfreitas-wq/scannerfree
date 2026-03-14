// DOM Elements
const cameraContainer = document.getElementById('camera-container');
const video = document.getElementById('video');
const btnCapture = document.getElementById('btn-capture');
const btnCloseCamera = document.getElementById('btn-close-camera');
const btnOpenCamera = document.getElementById('btn-open-camera');
const btnTriggerUpload = document.getElementById('btn-trigger-upload');
const fileUpload = document.getElementById('file-upload');
const emptyState = document.getElementById('empty-state');
const documentCanvas = document.getElementById('document-canvas');
const filterBar = document.getElementById('filter-bar');
const filterBtns = document.querySelectorAll('.filter-btn');

// Bottom Nav & Top Nav Actions
const btnExport = document.getElementById('btn-export');
const btnExtractText = document.getElementById('btn-extract-text');
const btnRetake = document.getElementById('nav-retake');

// OCR Modal
const ocrModal = document.getElementById('ocr-modal');
const btnCloseModal = document.getElementById('btn-close-modal');
const ocrResultText = document.getElementById('ocr-result-text');
const ocrLoader = document.getElementById('ocr-loader');
const btnCopyText = document.getElementById('btn-copy-text');

let currentStream = null;
let originalImage = null; // Store the original Image object
let currentMode = 'original'; // original, magic, grayscale, bw

// --- Camera & Upload Logic ---
async function openCamera() {
    try {
        currentStream = await navigator.mediaDevices.getUserMedia({ 
            video: { facingMode: 'environment' } // Prefer back camera
        });
        video.srcObject = currentStream;
        cameraContainer.classList.remove('hidden');
    } catch (err) {
        alert("Não foi possível acessar a câmera. Verifique as permissões ou faça upload.");
        console.error(err);
    }
}

function closeCamera() {
    if (currentStream) {
        currentStream.getTracks().forEach(track => track.stop());
        currentStream = null;
    }
    cameraContainer.classList.add('hidden');
}

function takePhoto() {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    
    // Convert to Image to store
    const imgData = canvas.toDataURL('image/jpeg');
    loadToCanvas(imgData);
    closeCamera();
}

function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
        loadToCanvas(event.target.result);
    };
    reader.readAsDataURL(file);
}

function loadToCanvas(dataUrl) {
    const img = new Image();
    img.onload = () => {
        originalImage = img;
        emptyState.classList.add('hidden');
        documentCanvas.classList.remove('hidden');
        filterBar.classList.remove('hidden');
        
        enableActions();
        applyFilter(currentMode);
    };
    img.src = dataUrl;
}

function enableActions() {
    btnExport.disabled = false;
    btnExtractText.disabled = false;
    btnRetake.disabled = false;
}

function resetApp() {
    originalImage = null;
    emptyState.classList.remove('hidden');
    documentCanvas.classList.add('hidden');
    filterBar.classList.add('hidden');
    
    btnExport.disabled = true;
    btnExtractText.disabled = true;
    btnRetake.disabled = true;
}

// --- Image Processing (Filters) ---
function applyFilter(mode) {
    if (!originalImage) return;
    currentMode = mode;
    
    // Update UI active state
    filterBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    // We do pixel manipulation so we can export exactly what we see
    // Set canvas dimensions
    // Max width/height to avoid memory crash, keeping aspect ratio
    const maxW = 1600;
    const maxH = 1600;
    let w = originalImage.width;
    let h = originalImage.height;
    
    if (w > maxW || h > maxH) {
        const ratio = Math.min(maxW / w, maxH / h);
        w *= ratio;
        h *= ratio;
    }
    
    documentCanvas.width = w;
    documentCanvas.height = h;
    const ctx = documentCanvas.getContext('2d', { willReadFrequently: true });
    
    // Draw original
    ctx.drawImage(originalImage, 0, 0, w, h);
    
    if (mode === 'original') return;

    // Get pixels
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    for (let i = 0; i < data.length; i += 4) {
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];
        
        // Luminance
        const v = 0.2126 * r + 0.7152 * g + 0.0722 * b;

        if (mode === 'grayscale') {
            data[i] = data[i + 1] = data[i + 2] = v;
        } else if (mode === 'magic') {
            // Contrast + brightness enhancement
            let f = (259 * (100 + 255)) / (255 * (259 - 100)); // Increase contrast
            r = f * (r - 128) + 128 + 30; // 30 is extra brightness
            g = f * (g - 128) + 128 + 30;
            b = f * (b - 128) + 128 + 30;
            
            // Clamp
            data[i] = Math.min(255, Math.max(0, r));
            data[i+1] = Math.min(255, Math.max(0, g));
            data[i+2] = Math.min(255, Math.max(0, b));
        } else if (mode === 'bw') {
            // Thresholding for documents
            const threshold = 140; // Adjust as needed
            const val = v >= threshold ? 255 : 0;
            data[i] = data[i + 1] = data[i + 2] = val;
        }
    }
    ctx.putImageData(imgData, 0, 0);
}

// --- PDF Generation ---
async function generatePDF() {
    if (!originalImage) return;
    
    btnExport.innerHTML = '<span class="material-symbols-rounded spinner" style="margin:0; width:16px; height:16px;"></span> Gerando...';
    btnExport.disabled = true;

    try {
        const { jsPDF } = window.jspdf;
        // Output image format
        const imgData = documentCanvas.toDataURL('image/jpeg', 0.8);
        
        const pdf = new jsPDF({
            orientation: documentCanvas.width > documentCanvas.height ? 'landscape' : 'portrait',
            unit: 'px',
            format: [documentCanvas.width, documentCanvas.height]
        });

        pdf.addImage(imgData, 'JPEG', 0, 0, documentCanvas.width, documentCanvas.height);
        pdf.save('Document_ScannerPro.pdf');
    } catch (err) {
        alert("Erro ao gerar PDF: " + err);
    } finally {
        btnExport.innerHTML = '<span class="material-symbols-rounded">picture_as_pdf</span> Gerar PDF';
        btnExport.disabled = false;
    }
}

// --- OCR Extraction ---
async function extractText() {
    if (!originalImage) return;
    
    // Animação de escaneamento visual
    document.querySelector('.scanning-beam').classList.remove('hidden');
    
    ocrModal.classList.remove('hidden', 'fade-out');
    ocrLoader.classList.remove('hidden');
    btnCopyText.disabled = true;
    ocrResultText.value = '';

    try {
        // Tesseract V4
        const imgData = documentCanvas.toDataURL('image/jpeg', 0.9);
        const result = await Tesseract.recognize(
            imgData,
            'por', // Portuguese language
            { logger: m => console.log(m) }
        );
        
        ocrResultText.value = result.data.text || "Nenhum texto detectado nesta imagem.";
    } catch (err) {
        ocrResultText.value = "Erro ao processar a imagem. Tente novamente mais tarde.";
        console.error(err);
    } finally {
        document.querySelector('.scanning-beam').classList.add('hidden');
        ocrLoader.classList.add('hidden');
        btnCopyText.disabled = false;
    }
}

// --- Register Event Listeners ---
btnOpenCamera.addEventListener('click', openCamera);
btnCloseCamera.addEventListener('click', closeCamera);
btnCapture.addEventListener('click', takePhoto);

btnTriggerUpload.addEventListener('click', () => fileUpload.click());
fileUpload.addEventListener('change', handleFileUpload);

filterBtns.forEach(btn => {
    btn.addEventListener('click', (e) => applyFilter(e.currentTarget.dataset.mode));
});

btnRetake.addEventListener('click', resetApp);
btnExport.addEventListener('click', generatePDF);
btnExtractText.addEventListener('click', extractText);

// Close OCR modal
btnCloseModal.addEventListener('click', () => { ocrModal.classList.add('hidden'); });
btnCopyText.addEventListener('click', () => {
    ocrResultText.select();
    document.execCommand('copy');
    const originalText = btnCopyText.innerHTML;
    btnCopyText.innerHTML = '<span class="material-symbols-rounded">check</span> Copiado!';
    setTimeout(() => btnCopyText.innerHTML = originalText, 2000);
});
