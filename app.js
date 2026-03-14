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
const filterBtns = document.querySelectorAll('.filter-btn[data-mode]');

const autoDetectToggle = document.getElementById('auto-detect-toggle');
const cameraGuides = document.getElementById('camera-guides');

// Multiple Pages
const pagesContainer = document.getElementById('pages-container');
const pagesTrack = document.getElementById('pages-track');
let scannedPages = [];
let currentPageIndex = -1;

// Crop Elements
const imageWrapper = document.getElementById('image-wrapper');
const documentImage = document.getElementById('document-image');
const btnCrop = document.getElementById('btn-crop');
const btnCropConfirm = document.getElementById('btn-crop-confirm');
let cropper = null;

// Bottom Nav & Top Nav Actions
const btnExport = document.getElementById('btn-export');
const btnExtractText = document.getElementById('btn-extract-text');
const btnCancel = document.getElementById('nav-cancel');
const btnAddPage = document.getElementById('nav-add-page');

// OCR Modal
const ocrModal = document.getElementById('ocr-modal');
const btnCloseModal = document.getElementById('btn-close-modal');
const ocrResultText = document.getElementById('ocr-result-text');
const ocrLoader = document.getElementById('ocr-loader');
const btnCopyText = document.getElementById('btn-copy-text');

let currentStream = null;
let originalImage = null; // Store the original Image object for the current view
let currentMode = 'original'; // original, magic, grayscale, bw
let autoCaptureInterval = null;
let imageCapture = null;

// --- Camera & Upload Logic ---
async function openCamera() {
    try {
        // Request higher resolution for better quality and focus
        const constraints = { 
            video: { 
                facingMode: 'environment',
                width: { ideal: 3840 }, // Ask for 4K
                height: { ideal: 2160 },
                advanced: [{ focusMode: 'continuous' }] // Force focus
            } 
        };
        currentStream = await navigator.mediaDevices.getUserMedia(constraints);
        video.srcObject = currentStream;
        cameraContainer.classList.remove('hidden');
        
        // Setup ImageCapture API for native high-res photo capabilities
        const track = currentStream.getVideoTracks()[0];
        if (window.ImageCapture) {
            imageCapture = new ImageCapture(track);
        }
        
        if (autoDetectToggle.checked) {
            startAutoDetect();
        }
    } catch (err) {
        // Fallback for older devices
        try {
            currentStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            video.srcObject = currentStream;
            cameraContainer.classList.remove('hidden');
        } catch(fallbackErr) {
            alert("Não foi possível acessar a câmera. Tente por upload.");
        }
    }
}

function closeCamera() {
    if (currentStream) {
        currentStream.getTracks().forEach(track => track.stop());
        currentStream = null;
    }
    cameraContainer.classList.add('hidden');
    stopAutoDetect();
}

autoDetectToggle.addEventListener('change', (e) => {
    if (e.target.checked) startAutoDetect();
    else stopAutoDetect();
});

let lastFrameData = null;
function startAutoDetect() {
    cameraGuides.classList.remove('hidden');
    cameraGuides.classList.remove('detected');
    lastFrameData = null;
    
    // Create a small canvas for fast motion analysis
    const checkCanvas = document.createElement('canvas');
    const checkCtx = checkCanvas.getContext('2d', { willReadFrequently: true });
    checkCanvas.width = 100; checkCanvas.height = 100;
    
    let stableCount = 0;
    
    autoCaptureInterval = setInterval(() => {
        if (!video.videoWidth) return;
        
        checkCtx.drawImage(video, 0, 0, 100, 100);
        const currentData = checkCtx.getImageData(0,0,100,100).data;
        let diff = 0;
        
        if (lastFrameData) {
            for(let i=0; i<currentData.length; i+=4) {
                diff += Math.abs(currentData[i] - lastFrameData[i]);
            }
        }
        
        const avgDiff = diff / (100*100); // media de movimento
        
        if (lastFrameData && avgDiff < 10) { // Aparelho está firme/focado
            stableCount++;
            cameraGuides.classList.add('detected');
            
            if (stableCount >= 4) { // Firme por ~2 segundos, TIRA FOTO!
                stopAutoDetect();
                takePhoto();
            }
        } else {
            stableCount = 0;
            cameraGuides.classList.remove('detected');
        }
        
        lastFrameData = new Uint8ClampedArray(currentData);
    }, 400); // Check multiple times a second
}

function stopAutoDetect() {
    cameraGuides.classList.add('hidden');
    cameraGuides.classList.remove('detected');
    if (autoCaptureInterval) clearInterval(autoCaptureInterval);
}

async function takePhoto() {
    try {
        let dataUrl;
        
        if (imageCapture) {
            // Native Camera Snap! Full sensor resolution & autofocus
            const blob = await imageCapture.takePhoto();
            dataUrl = await new Promise(resolve => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result);
                reader.readAsDataURL(blob);
            });
        } else {
            // Fallback for iOS / Safari
            const canvas = document.createElement('canvas');
            canvas.width = video.videoWidth || 1920; 
            canvas.height = video.videoHeight || 1080;
            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingEnabled = false; // keep crisp
            ctx.drawImage(video, 0, 0);
            dataUrl = canvas.toDataURL('image/jpeg', 1.0);
        }
        
        loadToEditor(dataUrl);
        closeCamera();
    } catch(err) {
        console.error("Capture error: ", err);
    }
}

function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
        loadToEditor(event.target.result);
    };
    reader.readAsDataURL(file);
}

function loadToEditor(dataUrl) {
    const img = new Image();
    img.onload = () => {
        originalImage = img;
        emptyState.classList.add('hidden');
        documentCanvas.classList.remove('hidden');
        filterBar.classList.remove('hidden');
        imageWrapper.classList.add('hidden');
        
        enableActions();
        applyFilter('original'); // Reset to original filter
    };
    img.src = dataUrl;
}

function enableActions() {
    btnExtractText.disabled = false;
    btnCancel.disabled = false;
    btnAddPage.disabled = false;
    if (scannedPages.length > 0) btnExport.disabled = false;
}

// Reset current capture/view (does not clear saved pages)
function cancelCurrent() {
    originalImage = null;
    documentCanvas.classList.add('hidden');
    filterBar.classList.add('hidden');
    imageWrapper.classList.add('hidden');
    destroyCropper();
    
    btnExtractText.disabled = true;
    btnCancel.disabled = true;
    btnAddPage.disabled = true;
    
    if (scannedPages.length === 0) {
        emptyState.classList.remove('hidden');
        pagesContainer.classList.add('hidden');
        btnExport.disabled = true;
    } else {
        // Se cancelou e há páginas, mostra a página ativa atual
        loadSavedPage(currentPageIndex >= 0 ? currentPageIndex : 0);
    }
}

// --- Cropper (Recorte) ---
btnCrop.addEventListener('click', () => {
    if (!originalImage || cropper) return;
    
    // Setup for Cropper.js
    documentCanvas.classList.add('hidden');
    imageWrapper.classList.remove('hidden');
    documentImage.src = originalImage.src; // use the current base image
    
    // Toggle buttons
    btnCrop.classList.add('hidden');
    btnCropConfirm.classList.remove('hidden');
    
    cropper = new Cropper(documentImage, {
        viewMode: 2,
        autoCropArea: 0.9,
        background: false
    });
});

btnCropConfirm.addEventListener('click', () => {
    if (!cropper) return;
    
    // Get cropped canvas
    const canvas = cropper.getCroppedCanvas();
    const croppedDataUrl = canvas.toDataURL('image/jpeg', 1.0);
    
    // Update originalImage with the cropped version
    loadToEditor(croppedDataUrl);
    
    destroyCropper();
});

function destroyCropper() {
    if (cropper) {
        cropper.destroy();
        cropper = null;
    }
    btnCrop.classList.remove('hidden');
    btnCropConfirm.classList.add('hidden');
}


// --- Image Processing (Filters) ---
function applyFilter(mode) {
    if (!originalImage) return;
    currentMode = mode;
    
    filterBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    const w = originalImage.width;
    const h = originalImage.height;
    
    documentCanvas.width = w;
    documentCanvas.height = h;
    const ctx = documentCanvas.getContext('2d');
    
    // Utilização de Aceleração por Hardware (GPU) para filtros ultra rápidos e sem perda de resolução de imagem.
    if (mode === 'original') {
        ctx.filter = 'none';
    } else if (mode === 'magic') {
        // Melhora incrível na nitidez e clareza do papel
        ctx.filter = 'contrast(1.6) brightness(1.1) saturate(1.2) sepia(0.1)';
    } else if (mode === 'grayscale') {
        ctx.filter = 'grayscale(100%) contrast(1.2) brightness(1.1)';
    } else if (mode === 'bw') {
        // Efeito absoluto de B&W abusando de contraste intenso (threshold nativo)
        ctx.filter = 'grayscale(100%) contrast(100) brightness(1.15)';
    }
    
    // Desenha direto com a aceleração gráfica habilitada - preserva 100% dos pixels.
    ctx.drawImage(originalImage, 0, 0, w, h);
}

// --- Multiple Pages Management ---
btnAddPage.addEventListener('click', () => {
    if (!documentCanvas || documentCanvas.classList.contains('hidden')) return;
    
    const pageDataUrl = documentCanvas.toDataURL('image/jpeg', 0.9);
    
    // Check if we are updating an existing page or adding a new one
    // For simplicity, always add as a new page for now. 
    // To implement "Update", we'd check if we are currently viewing an existing `currentPageIndex`
    
    scannedPages.push(pageDataUrl);
    currentPageIndex = scannedPages.length - 1;
    
    renderThumbnails();
    btnExport.disabled = false;
    
    // Reset view ready for a new capture, but keep empty state hidden if we have pages
    cancelCurrent();
    
    // Alert user visually
    alert("Página adicionada com sucesso!");
});

function renderThumbnails() {
    pagesTrack.innerHTML = '';
    
    if (scannedPages.length > 0) {
        pagesContainer.classList.remove('hidden');
        emptyState.classList.add('hidden');
    } else {
        pagesContainer.classList.add('hidden');
        emptyState.classList.remove('hidden');
        btnExport.disabled = true;
    }
    
    scannedPages.forEach((pageUrl, index) => {
        const thumb = document.createElement('div');
        thumb.className = `thumbnail-page ${index === currentPageIndex ? 'active' : ''}`;
        
        const img = document.createElement('img');
        img.src = pageUrl;
        img.onclick = () => loadSavedPage(index);
        
        const num = document.createElement('span');
        num.className = 'page-number';
        num.textContent = index + 1;
        
        const delBtn = document.createElement('div');
        delBtn.className = 'delete-page-btn';
        delBtn.innerHTML = '×';
        delBtn.onclick = (e) => {
            e.stopPropagation();
            deletePage(index);
        };
        
        thumb.appendChild(img);
        thumb.appendChild(num);
        thumb.appendChild(delBtn);
        pagesTrack.appendChild(thumb);
    });
}

function loadSavedPage(index) {
    if (index < 0 || index >= scannedPages.length) return;
    currentPageIndex = index;
    loadToEditor(scannedPages[index]);
    renderThumbnails();
}

function deletePage(index) {
    scannedPages.splice(index, 1);
    if (scannedPages.length === 0) {
        currentPageIndex = -1;
        cancelCurrent();
    } else {
        if (currentPageIndex >= scannedPages.length) currentPageIndex = scannedPages.length - 1;
        loadSavedPage(currentPageIndex);
    }
    renderThumbnails();
}

// --- PDF Generation ---
async function generatePDF() {
    if (scannedPages.length === 0) return;
    
    btnExport.innerHTML = '<span class="material-symbols-rounded spinner" style="margin:0; width:16px; height:16px;"></span> Gerando...';
    btnExport.disabled = true;

    try {
        const { jsPDF } = window.jspdf;
        // Assume portrait output by default, but we can check the first image aspect ratio
        let pdf = null;
        
        for (let i = 0; i < scannedPages.length; i++) {
            const pageData = scannedPages[i];
            
            // Get dimensions
            const img = new Image();
            await new Promise(resolve => {
                img.onload = resolve;
                img.src = pageData;
            });
            
            const isLandscape = img.width > img.height;
            const orientation = isLandscape ? 'l' : 'p';
            
            // Standard A4 dimensions in pt: 595.28 x 841.89
            if (i === 0) {
                pdf = new jsPDF({ orientation, unit: 'px', format: [img.width, img.height] });
            } else {
                pdf.addPage([img.width, img.height], orientation);
            }
            
            pdf.addImage(img.src, 'JPEG', 0, 0, img.width, img.height);
        }
        
        pdf.save('Document_ScannerFree.pdf');
    } catch (err) {
        alert("Erro ao gerar PDF: " + err);
    } finally {
        btnExport.innerHTML = '<span class="material-symbols-rounded">picture_as_pdf</span> Gerar PDF';
        btnExport.disabled = false;
    }
}

// --- OCR Extraction ---
async function extractText() {
    if (!documentCanvas || documentCanvas.classList.contains('hidden')) return;
    
    document.querySelector('.scanning-beam').classList.remove('hidden');
    
    ocrModal.classList.remove('hidden', 'fade-out');
    ocrLoader.classList.remove('hidden');
    btnCopyText.disabled = true;
    ocrResultText.value = '';

    try {
        const imgData = documentCanvas.toDataURL('image/jpeg', 0.9);
        const result = await Tesseract.recognize(imgData, 'por');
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

btnCancel.addEventListener('click', cancelCurrent);
btnExport.addEventListener('click', generatePDF);
btnExtractText.addEventListener('click', extractText);

btnCloseModal.addEventListener('click', () => { ocrModal.classList.add('hidden'); });
btnCopyText.addEventListener('click', () => {
    ocrResultText.select();
    document.execCommand('copy');
    const originalText = btnCopyText.innerHTML;
    btnCopyText.innerHTML = '<span class="material-symbols-rounded">check</span> Copiado!';
    setTimeout(() => btnCopyText.innerHTML = originalText, 2000);
});
