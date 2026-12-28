/* =====================================================
   HELPER FACE RECOGNITION, LIVENESS & GEO-LOCK
   Dipakai bersama oleh absensi.html (kiosk tanpa login)
   dan pages/absensi-admin.html (upload foto wajah admin).
===================================================== */

const FACE_MODEL_CDN =
    "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/model";

let faceModelsLoadPromise = null;

function isFaceApiReady() {
    return typeof faceapi !== "undefined" &&
        faceapi.nets &&
        faceapi.nets.tinyFaceDetector &&
        faceapi.nets.faceLandmark68Net &&
        faceapi.nets.faceRecognitionNet;
}

async function loadFaceModels(onProgress) {
    if (!isFaceApiReady()) {
        throw new Error("Library face-api belum termuat. Periksa koneksi internet.");
    }

    if (faceModelsLoadPromise) {
        return faceModelsLoadPromise;
    }

    faceModelsLoadPromise = (async () => {
        if (typeof onProgress === "function") {
            onProgress("Memuat model deteksi wajah (1/3)...");
        }
        await faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODEL_CDN);

        if (typeof onProgress === "function") {
            onProgress("Memuat model landmark wajah (2/3)...");
        }
        await faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODEL_CDN);

        if (typeof onProgress === "function") {
            onProgress("Memuat model pengenalan wajah (3/3)...");
        }
        await faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODEL_CDN);

        if (typeof onProgress === "function") {
            onProgress("Model wajah siap.");
        }
    })().catch((err) => {
        faceModelsLoadPromise = null;
        throw err;
    });

    return faceModelsLoadPromise;
}

function getTinyDetectorOptions(inputSize = 320, scoreThreshold = 0.5) {
    return new faceapi.TinyFaceDetectorOptions({
        inputSize,
        scoreThreshold
    });
}

async function detectSingleFaceWithDescriptor(mediaEl, inputSize = 320) {
    return await faceapi
        .detectSingleFace(mediaEl, getTinyDetectorOptions(inputSize, 0.5))
        .withFaceLandmarks()
        .withFaceDescriptor();
}

async function detectAllFacesInImage(imgEl, inputSize = 416) {
    return await faceapi
        .detectAllFaces(imgEl, getTinyDetectorOptions(inputSize, 0.45))
        .withFaceLandmarks()
        .withFaceDescriptors();
}

function pointDistance(p1, p2) {
    const dx = p1.x - p2.x;
    const dy = p1.y - p2.y;
    return Math.hypot(dx, dy);
}

/* Eye Aspect Ratio (EAR) untuk deteksi kedip mata */
function computeEyeAspectRatio(eye) {
    if (!eye || eye.length < 6) return 1;
    const vertical1 = pointDistance(eye[1], eye[5]);
    const vertical2 = pointDistance(eye[2], eye[4]);
    const horizontal = pointDistance(eye[0], eye[3]);
    if (horizontal === 0) return 1;
    return (vertical1 + vertical2) / (2 * horizontal);
}

function getAverageEAR(landmarks) {
    const leftEAR = computeEyeAspectRatio(landmarks.getLeftEye());
    const rightEAR = computeEyeAspectRatio(landmarks.getRightEye());
    return (leftEAR + rightEAR) / 2;
}

/* Rasio posisi hidung relatif terhadap tengah rahang (yaw kiri/kanan)
   Catatan: video preview biasanya di-mirror dengan CSS scaleX(-1),
   namun koordinat landmark tetap dari kamera mentah.
   Nilai negatif/positif menandakan arah menoleh. */
function getHeadYawRatio(landmarks) {
    const jaw = landmarks.getJawOutline();
    const nose = landmarks.getNose();
    if (!jaw || jaw.length < 17 || !nose || nose.length < 4) return 0;

    const leftJaw = jaw[0];
    const rightJaw = jaw[16];
    const noseTip = nose[3];

    const faceWidth = rightJaw.x - leftJaw.x;
    if (Math.abs(faceWidth) < 1) return 0;

    const midX = (leftJaw.x + rightJaw.x) / 2;
    return (noseTip.x - midX) / faceWidth;
}

/* Rumus Haversine (meter) untuk preview jarak di browser */
function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
            Math.cos(toRad(lat2)) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2);
    const c = 2 * Math.asin(Math.min(1, Math.sqrt(a)));
    return R * c;
}

/* Kompres elemen video/image ke Blob JPEG kecil agar hemat kuota Storage */
function compressMediaToJpegBlob(mediaEl, maxWidth = 640, quality = 0.72) {
    const srcW = mediaEl.videoWidth || mediaEl.naturalWidth || mediaEl.width;
    const srcH = mediaEl.videoHeight || mediaEl.naturalHeight || mediaEl.height;
    const scale = srcW > maxWidth ? maxWidth / srcW : 1;
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext("2d");
    ctx.drawImage(mediaEl, 0, 0, targetW, targetH);

    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => {
                if (blob) {
                    resolve(blob);
                } else {
                    reject(new Error("Gagal mengompres gambar."));
                }
            },
            "image/jpeg",
            quality
        );
    });
}
