import React, { useEffect, useRef, useState, useCallback } from 'react';

export type RadiologyPresetId = 'default' | 'caries' | 'endo' | 'perio' | 'invert';

export interface RadiologyPresetConfig {
  label: string;
  brightness: number;
  contrast: number;
  gamma: number;
  sharpen: number;
  isInverted: boolean;
}

export const RADIOLOGY_PRESETS: Record<RadiologyPresetId, RadiologyPresetConfig> = {
  default: {
    label: 'Padrão',
    brightness: 100,
    contrast: 100,
    gamma: 1.0,
    sharpen: 0,
    isInverted: false,
  },
  caries: {
    label: 'Cárie / Esmalte',
    brightness: 102,
    contrast: 138,
    gamma: 0.85,
    sharpen: 0.85,
    isInverted: false,
  },
  endo: {
    label: 'Endo / Ápice',
    brightness: 112,
    contrast: 128,
    gamma: 1.25,
    sharpen: 0.55,
    isInverted: false,
  },
  perio: {
    label: 'Osso / Perio',
    brightness: 108,
    contrast: 118,
    gamma: 0.78,
    sharpen: 0.35,
    isInverted: false,
  },
  invert: {
    label: 'Negativo',
    brightness: 100,
    contrast: 112,
    gamma: 1.0,
    sharpen: 0.25,
    isInverted: true,
  },
};

export interface WebGLRadiographCanvasProps {
  src: string;
  alt?: string;
  brightness?: number;
  contrast?: number;
  gamma?: number;
  sharpen?: number;
  isInverted?: boolean;
  loupeEnabled?: boolean;
  loupeZoom?: number;
  loupeSize?: number;
  className?: string;
  style?: React.CSSProperties;
  onImageLoad?: (size: { width: number; height: number }) => void;
  onPointerDown?: React.PointerEventHandler<HTMLElement>;
  onPointerMove?: React.PointerEventHandler<HTMLElement>;
  onPointerUp?: React.PointerEventHandler<HTMLElement>;
  onPointerLeave?: React.PointerEventHandler<HTMLElement>;
  onMouseDown?: React.MouseEventHandler<HTMLElement>;
  onMouseMove?: React.MouseEventHandler<HTMLElement>;
  onMouseUp?: React.MouseEventHandler<HTMLElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLElement>;
  onClick?: React.MouseEventHandler<HTMLElement>;
}

const VERTEX_SHADER_SRC = `#version 300 es
in vec2 a_position;
in vec2 a_texCoord;
out vec2 v_texCoord;

void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  v_texCoord = a_texCoord;
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

uniform sampler2D u_image;
uniform vec2 u_texelSize;
uniform float u_brightness;
uniform float u_contrast;
uniform float u_gamma;
uniform float u_sharpen;
uniform float u_invert;

in vec2 v_texCoord;
out vec4 fragColor;

float rgbToLuminance(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec4 centerSample = texture(u_image, v_texCoord);
  float c = rgbToLuminance(centerSample.rgb);

  // 3x3 Gaussian blur for unsharp mask sharpening
  float tl = rgbToLuminance(texture(u_image, v_texCoord + vec2(-u_texelSize.x, -u_texelSize.y)).rgb);
  float tc = rgbToLuminance(texture(u_image, v_texCoord + vec2(0.0, -u_texelSize.y)).rgb);
  float tr = rgbToLuminance(texture(u_image, v_texCoord + vec2(u_texelSize.x, -u_texelSize.y)).rgb);
  float ml = rgbToLuminance(texture(u_image, v_texCoord + vec2(-u_texelSize.x, 0.0)).rgb);
  float mr = rgbToLuminance(texture(u_image, v_texCoord + vec2(u_texelSize.x, 0.0)).rgb);
  float bl = rgbToLuminance(texture(u_image, v_texCoord + vec2(-u_texelSize.x, u_texelSize.y)).rgb);
  float bc = rgbToLuminance(texture(u_image, v_texCoord + vec2(0.0, u_texelSize.y)).rgb);
  float br = rgbToLuminance(texture(u_image, v_texCoord + vec2(u_texelSize.x, u_texelSize.y)).rgb);

  float blurred = (c * 4.0 + (tc + ml + mr + bc) * 2.0 + (tl + tr + bl + br)) / 16.0;
  float l = clamp(c + u_sharpen * (c - blurred), 0.0, 1.0);

  // Gamma correction
  float safeGamma = max(u_gamma, 0.05);
  l = pow(max(l, 0.0001), 1.0 / safeGamma);

  // Brightness & Contrast matching CSS filter semantics
  l = clamp(((l * u_brightness) - 0.5) * u_contrast + 0.5, 0.0, 1.0);

  // Pure grayscale inversion (avoids cyan/blue scanner casts)
  if (u_invert > 0.5) {
    l = 1.0 - l;
  }

  fragColor = vec4(vec3(l), centerSample.a);
}
`;

interface GlResources {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  vao: WebGLVertexArrayObject;
  uniforms: {
    image: WebGLUniformLocation | null;
    texelSize: WebGLUniformLocation | null;
    brightness: WebGLUniformLocation | null;
    contrast: WebGLUniformLocation | null;
    gamma: WebGLUniformLocation | null;
    sharpen: WebGLUniformLocation | null;
    invert: WebGLUniformLocation | null;
  };
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function initWebGL2(canvas: HTMLCanvasElement): GlResources | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      preserveDrawingBuffer: true,
    });
  } catch {
    return null;
  }
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const vao = gl.createVertexArray();
  const posBuffer = gl.createBuffer();
  const texBuffer = gl.createBuffer();
  const texture = gl.createTexture();
  if (!vao || !posBuffer || !texBuffer || !texture) {
    gl.deleteProgram(program);
    return null;
  }

  gl.bindVertexArray(vao);

  const posLoc = gl.getAttribLocation(program, 'a_position');
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  const texLoc = gl.getAttribLocation(program, 'a_texCoord');
  gl.bindBuffer(gl.ARRAY_BUFFER, texBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(texLoc);
  gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

  gl.bindVertexArray(null);

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  return {
    gl,
    program,
    texture,
    vao,
    uniforms: {
      image: gl.getUniformLocation(program, 'u_image'),
      texelSize: gl.getUniformLocation(program, 'u_texelSize'),
      brightness: gl.getUniformLocation(program, 'u_brightness'),
      contrast: gl.getUniformLocation(program, 'u_contrast'),
      gamma: gl.getUniformLocation(program, 'u_gamma'),
      sharpen: gl.getUniformLocation(program, 'u_sharpen'),
      invert: gl.getUniformLocation(program, 'u_invert'),
    },
  };
}

export const WebGLRadiographCanvas: React.FC<WebGLRadiographCanvasProps> = ({
  src,
  alt = 'Radiografia odontológica',
  brightness = 100,
  contrast = 100,
  gamma = 1.0,
  sharpen = 0,
  isInverted = false,
  loupeEnabled = false,
  loupeZoom = 2.5,
  loupeSize = 156,
  className = '',
  style,
  onImageLoad,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerLeave,
  onMouseDown,
  onMouseMove,
  onMouseUp,
  onMouseLeave,
  onClick,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);
  const glResRef = useRef<GlResources | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  const [useFallback, setUseFallback] = useState(false);
  const [imageReady, setImageReady] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number }>({
    width: 1000,
    height: 500,
  });
  const [loupePointer, setLoupePointer] = useState<{
    normX: number;
    normY: number;
    parentScale: number;
  } | null>(null);

  const renderWebGLFrame = useCallback(() => {
    const res = glResRef.current;
    const canvas = canvasRef.current;
    const img = imageRef.current;
    if (!res || !canvas || !img || useFallback) return;

    const { gl, program, vao, uniforms } = res;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, res.texture);
    gl.uniform1i(uniforms.image, 0);
    gl.uniform2f(uniforms.texelSize, 1 / Math.max(1, canvas.width), 1 / Math.max(1, canvas.height));
    gl.uniform1f(uniforms.brightness, brightness / 100);
    gl.uniform1f(uniforms.contrast, contrast / 100);
    gl.uniform1f(uniforms.gamma, gamma);
    gl.uniform1f(uniforms.sharpen, sharpen);
    gl.uniform1f(uniforms.invert, isInverted ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }, [brightness, contrast, gamma, sharpen, isInverted, useFallback]);

  const renderWebGLFrameRef = useRef(renderWebGLFrame);
  useEffect(() => {
    renderWebGLFrameRef.current = renderWebGLFrame;
  }, [renderWebGLFrame]);

  // Initialize WebGL2 once on mount (when not in fallback)
  useEffect(() => {
    if (useFallback) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!glResRef.current) {
      const resources = initWebGL2(canvas);
      if (!resources) {
        setUseFallback(true);
        return;
      }
      glResRef.current = resources;
    }

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      setUseFallback(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    return () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      const resources = glResRef.current;
      if (resources) {
        resources.gl.deleteTexture(resources.texture);
        resources.gl.deleteProgram(resources.program);
        resources.gl.deleteVertexArray(resources.vao);
        glResRef.current = null;
      }
    };
  }, [useFallback]);

  // Load image and upload texture
  useEffect(() => {
    if (!src) {
      setImageReady(false);
      return;
    }

    let cancelled = false;
    setImageReady(false);

    const loadImg = (withCors: boolean) => {
      const img = new Image();
      if (withCors && !src.startsWith('data:') && !src.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }

      img.onload = () => {
        if (cancelled) return;
        const w = img.naturalWidth || 1000;
        const h = img.naturalHeight || 500;
        imageRef.current = img;
        setNaturalSize({ width: w, height: h });
        setImageReady(true);
        onImageLoad?.({ width: w, height: h });

        const canvas = canvasRef.current;
        const res = glResRef.current;
        if (!useFallback && canvas && res) {
          try {
            const { gl } = res;
            const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
            const scale = Math.min(1, maxTex / Math.max(w, h));
            canvas.width = Math.max(1, Math.round(w * scale));
            canvas.height = Math.max(1, Math.round(h * scale));

            gl.bindTexture(gl.TEXTURE_2D, res.texture);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
            renderWebGLFrameRef.current();
          } catch {
            // SecurityError (tainted canvas) or GPU upload issue -> fallback cleanly to CSS/<img>
            setUseFallback(true);
          }
        }
      };

      img.onerror = () => {
        if (cancelled) return;
        if (withCors) {
          // Retry without crossOrigin and switch to CSS fallback
          setUseFallback(true);
          loadImg(false);
        }
      };

      img.src = src;
    };

    loadImg(!useFallback);

    return () => {
      cancelled = true;
    };
  }, [src, useFallback, onImageLoad]);

  // Re-render WebGL frame whenever shader parameters change
  useEffect(() => {
    if (imageReady && !useFallback) {
      renderWebGLFrame();
    }
  }, [imageReady, useFallback, renderWebGLFrame]);

  // Draw crisp raw high-res crop into magnifying loupe canvas
  useEffect(() => {
    if (!loupeEnabled || !loupePointer || !imageReady || !imageRef.current) return;
    const loupeCanvas = loupeCanvasRef.current;
    const targetEl = wrapperRef.current;
    const img = imageRef.current;
    if (!loupeCanvas || !targetEl) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const targetPx = Math.round(loupeSize * dpr);
    if (loupeCanvas.width !== targetPx || loupeCanvas.height !== targetPx) {
      loupeCanvas.width = targetPx;
      loupeCanvas.height = targetPx;
    }

    const ctx = loupeCanvas.getContext('2d');
    if (!ctx) return;

    const dispW = Math.max(1, targetEl.clientWidth);
    const dispH = Math.max(1, targetEl.clientHeight);
    const natW = img.naturalWidth || naturalSize.width;
    const natH = img.naturalHeight || naturalSize.height;

    // Crop source dimensions in natural pixels so magnification is exact loupeZoom relative to unzoomed display
    const srcW = (loupeSize / loupeZoom) * (natW / dispW);
    const srcH = (loupeSize / loupeZoom) * (natH / dispH);
    const centerX = loupePointer.normX * natW;
    const centerY = loupePointer.normY * natH;
    const sx = centerX - srcW / 2;
    const sy = centerY - srcH / 2;

    ctx.save();
    ctx.clearRect(0, 0, targetPx, targetPx);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, targetPx, targetPx);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Clip source coordinates safely within natural bounds
    const safeSx = Math.max(0, sx);
    const safeSy = Math.max(0, sy);
    const safeEx = Math.min(natW, sx + srcW);
    const safeEy = Math.min(natH, sy + srcH);
    const drawW = Math.max(0, safeEx - safeSx);
    const drawH = Math.max(0, safeEy - safeSy);

    if (drawW > 0 && drawH > 0) {
      const dx = ((safeSx - sx) / srcW) * targetPx;
      const dy = ((safeSy - sy) / srcH) * targetPx;
      const dw = (drawW / srcW) * targetPx;
      const dh = (drawH / srcH) * targetPx;
      ctx.drawImage(img, safeSx, safeSy, drawW, drawH, dx, dy, dw, dh);
    }
    ctx.restore();
  }, [loupeEnabled, loupePointer, imageReady, loupeSize, loupeZoom, naturalSize]);

  const updateLoupeFromClient = (clientX: number, clientY: number) => {
    if (!loupeEnabled || !wrapperRef.current) return;
    const el = wrapperRef.current;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const normX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const parentScale = el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
    setLoupePointer({ normX, normY, parentScale: Math.max(0.25, parentScale) });
  };

  const handlePointerMoveInternal: React.PointerEventHandler<HTMLDivElement> = (e) => {
    updateLoupeFromClient(e.clientX, e.clientY);
    onPointerMove?.(e);
  };

  const handlePointerLeaveInternal: React.PointerEventHandler<HTMLDivElement> = (e) => {
    setLoupePointer(null);
    onPointerLeave?.(e);
  };

  const handleMouseMoveInternal: React.MouseEventHandler<HTMLDivElement> = (e) => {
    updateLoupeFromClient(e.clientX, e.clientY);
    onMouseMove?.(e);
  };

  const handleMouseLeaveInternal: React.MouseEventHandler<HTMLDivElement> = (e) => {
    setLoupePointer(null);
    onMouseLeave?.(e);
  };

  // Approximate gamma for CSS fallback using contrast curve adjustment
  const fallbackContrast = Math.round(contrast * (gamma < 1 ? 1 + (1 - gamma) * 0.25 : 1));
  const fallbackBrightness = Math.round(brightness * (gamma > 1 ? 1 + (gamma - 1) * 0.12 : 1));
  const cssFilter = `grayscale(1) brightness(${fallbackBrightness}%) contrast(${fallbackContrast}%) ${
    isInverted ? 'invert(1)' : ''
  }`;

  return (
    <div
      ref={wrapperRef}
      onPointerDown={onPointerDown}
      onPointerMove={handlePointerMoveInternal}
      onPointerUp={onPointerUp}
      onPointerLeave={handlePointerLeaveInternal}
      onMouseDown={onMouseDown}
      onMouseMove={handleMouseMoveInternal}
      onMouseUp={onMouseUp}
      onMouseLeave={handleMouseLeaveInternal}
      onClick={onClick}
      className="relative inline-block leading-none"
    >
      {useFallback ? (
        <img
          src={src}
          alt={alt}
          data-testid="radiograph-canvas-surface"
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) {
              imageRef.current = img;
              setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
              setImageReady(true);
              onImageLoad?.({ width: img.naturalWidth, height: img.naturalHeight });
            }
          }}
          style={{
            ...style,
            filter: cssFilter,
          }}
          className={className}
        />
      ) : (
        <canvas
          ref={canvasRef}
          aria-label={alt}
          data-testid="radiograph-canvas-surface"
          style={{
            ...style,
            aspectRatio: `${naturalSize.width} / ${naturalSize.height}`,
          }}
          className={className}
        />
      )}

      {loupeEnabled && loupePointer && imageReady && (
        <div
          style={{
            left: `${loupePointer.normX * 100}%`,
            top: `${loupePointer.normY * 100}%`,
            width: `${loupeSize}px`,
            height: `${loupeSize}px`,
            transform: `translate(-50%, -50%) scale(${1 / loupePointer.parentScale})`,
          }}
          className="pointer-events-none absolute z-30 rounded-full overflow-hidden border-2 border-indigo-400 shadow-[0_0_24px_rgba(0,0,0,0.75)] ring-2 ring-white/40 bg-zinc-950"
        >
          <canvas ref={loupeCanvasRef} className="w-full h-full block" />
          {/* Precision Crosshair */}
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="absolute inset-x-0 h-px bg-cyan-400/50" />
            <div className="absolute inset-y-0 w-px bg-cyan-400/50" />
            <div className="w-2.5 h-2.5 rounded-full border border-cyan-300/90" />
          </div>
          <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-zinc-950/85 border border-zinc-700 text-[9px] font-mono font-bold text-cyan-300 tracking-tight">
            {loupeZoom.toFixed(1)}× HD
          </div>
        </div>
      )}
    </div>
  );
};
