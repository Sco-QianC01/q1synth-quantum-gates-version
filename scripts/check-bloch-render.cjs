// Read the WebGL buffer during a resize draw, before Chromium presents and clears it.
module.exports = canvases => Promise.all(canvases.map(canvas => new Promise((resolve, reject) => {
    const host = canvas.parentElement;
    const originalWidth = host.style.width;
    const finish = () => {
        observer.disconnect();
        clearTimeout(timeout);
        host.style.width = originalWidth;
    };
    const observer = new ResizeObserver(() => {
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        const { width, height } = canvas;
        const pixels = new Uint8Array(width * height * 4);
        if (gl) gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let colored = 0;
        for (let i = 3; i < pixels.length; i += 4) {
            if (pixels[i]) colored++;
        }
        requestAnimationFrame(() => {
            finish();
            resolve({ width, height, colored });
        });
    });
    const timeout = setTimeout(() => {
        finish();
        reject(new Error('Bloch canvas did not resize'));
    }, 2000);
    observer.observe(host);
    host.style.width = `${host.clientWidth + 1}px`;
})));
