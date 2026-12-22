import * as THREE from './three.js';
import { RNG, lerp } from './util.js';

// Tileable cloud density shared by the sky, its planar reflection and the
// environment probe. Mipmaps keep the distant strata stable at the horizon.
let clouds;
function cloudMap() {
  if (clouds) return clouds;
  const size = 512, seed = new RNG(714), lattice = Float32Array.from({length:128*128},()=>seed.next());
  const noise = (x,y,period) => {
    const ix=Math.floor(x), iy=Math.floor(y), mask=period-1;
    let u=x-ix, v=y-iy; u=u*u*(3-2*u); v=v*v*(3-2*v);
    const at=(i,j)=>lattice[(i&mask)+128*(j&mask)];
    return lerp(lerp(at(ix,iy),at(ix+1,iy),u),lerp(at(ix,iy+1),at(ix+1,iy+1),u),v);
  };
  const data = new Uint8Array(size*size);
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    let u=x/size, v=y/size;
    const warpX=noise(u*4+1.4,v*4+2,4), warpY=noise(u*4+3.1,v*4+0.8,4);
    u+=0.12*warpX; v+=0.12*warpY;
    let sum=0, amp=0.5;
    for (let f=4; f<=128; f*=2) { sum+=amp*noise(u*f+11.7,v*f+21.6,f); amp*=0.52; }
    data[y*size+x]=Math.round(255*Math.min(1,sum));
  }
  clouds = new THREE.DataTexture(data,size,size,THREE.RedFormat);
  clouds.wrapS=clouds.wrapT=THREE.RepeatWrapping;
  clouds.magFilter=THREE.LinearFilter; clouds.minFilter=THREE.LinearMipmapLinearFilter;
  clouds.generateMipmaps=true; clouds.needsUpdate=true;
  return clouds;
}

// Sky dome for any hour: horizon haze, zenith, sun glow, dusk afterglow, moon, stars and slow procedural clouds.
export function makeSky(sunDir) {
  const uniforms = {
    cloudField: { value: cloudMap() }, sunDir: { value: sunDir.clone() }, time: { value: 0 },
    zenith: { value: new THREE.Color(0.17, 0.31, 0.58) }, horizon: { value: new THREE.Color(0.66, 0.7, 0.72) }, ground: { value: new THREE.Color(0.55, 0.52, 0.46) },
    moonDir: { value: new THREE.Vector3(-0.5, 0.4, 0.3).normalize() }, night: { value: 0 }, dusk: { value: 0 }, noStars: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
uniform vec3 sunDir; uniform float time; uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground;
uniform sampler2D cloudField; uniform vec3 moonDir; uniform float night; uniform float dusk; uniform float noStars;
varying vec3 vDir;
#include <common>
float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float h31(vec3 p){ return fract(sin(dot(p, vec3(41.3, 289.1, 117.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir); float h = d.y;
  vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.5));
  col = mix(col, ground, (1.0-smoothstep(-0.2, 0.0, h)));
  float sd = max(dot(d, sunDir), 0.0); float sunUp = smoothstep(-0.12, 0.02, sunDir.y);
  // sun glow, warmer and wider near the horizon (dusk / dawn afterglow toward the sun's azimuth)
  vec3 glowC = mix(vec3(1.0, 0.86, 0.66), vec3(1.0, 0.5, 0.25), dusk);
  col += glowC * (pow(sd, 7.0) * (0.12 + 0.43 * dusk) + pow(sd, 60.0) * 0.42) * sunUp;
  float az = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(sunDir.x, 0.0, sunDir.z))), 0.0);
  col += vec3(0.9, 0.42, 0.2) * dusk * pow(az, 3.0) * exp(-max(h, 0.0) * 7.0) * 0.55 * smoothstep(-0.25, 0.0, sunDir.y);
  col = mix(col, horizon * 1.06, exp(-abs(h) * 10.0) * 0.45);
  // stars and moon
  if (h > 0.0 && night > 0.01 && noStars < 0.5) {
    vec3 sp = d * 300.0; vec3 cell = floor(sp); float r = h31(cell);
    if (r > 0.985) { vec3 c = cell + 0.5 + (vec3(h31(cell + 1.3), h31(cell + 2.7), h31(cell + 4.1)) - 0.5) * 0.6; float dd = length(sp - c); float tw = 0.75 + 0.25 * sin(time * (1.5 + r * 4.0) + r * 60.0);
      col += vec3(0.85, 0.9, 1.0) * smoothstep(0.42, 0.0, dd) * (r - 0.985) * 70.0 * tw * night * smoothstep(0.0, 0.25, h); }
    // the Milky Way: a faint band
    float band = exp(-pow(dot(d, normalize(vec3(0.3, 0.55, -0.78))) * 3.2, 2.0)); col += vec3(0.05, 0.055, 0.07) * band * fbm(d.xz * 9.0 / (h + 0.3)) * night;
  }
  float md = max(dot(d, moonDir), 0.0);
  if (moonDir.y > -0.05) {
    float disc = smoothstep(0.99975, 0.99985, md);
    vec3 mcol = vec3(0.95, 0.93, 0.85) * (0.9 + 0.1 * vn(d.xy * 900.0));
    col = mix(col, mcol * (1.0 + night * 2.0), disc * (0.25 + 0.75 * night));
    col += vec3(0.4, 0.45, 0.6) * pow(md, 300.0) * 0.6 * night + vec3(0.25, 0.3, 0.42) * pow(md, 12.0) * 0.12 * night;
  }
  float disk = smoothstep(0.99991,0.99996,sd);
  col += vec3(1.0,0.83,0.52)*(disk*12.0 + pow(sd,2300.0)*1.15)*sunUp;
  if (h > 0.0) {
    // Project two cloud heights onto a curved sky. Foreshortening compresses
    // the shapes into thin banks in the distance instead of a wall at infinity.
    vec2 plane = d.xz / sqrt(h*h + 0.052);
    vec2 wind = vec2(time*0.00034,time*0.00011);
    vec2 uv = plane*0.215 + vec2(0.32,0.41) + wind;
    vec2 lightStep = sunDir.xz*0.034;
    float field = texture2D(cloudField,uv).r;
    float grain = texture2D(cloudField,uv*3.17+0.31).r;
    float density = field + 0.14*(grain-0.50);
    float mass = smoothstep(0.47,0.65,density);
    float facing = clamp(0.50 + 5.5*(field-texture2D(cloudField,uv+lightStep).r),0.0,1.0);
    float wisps = smoothstep(0.48,0.75,texture2D(cloudField,
      vec2(plane.x*0.085+plane.y*0.34,plane.y*0.81)+wind*0.48+0.23).r);
    float direct = smoothstep(-0.10,0.15,sunDir.y);
    vec3 cirrus = mix(vec3(0.77,0.83,0.94),vec3(1.32,0.78,0.47),dusk);
    col = mix(col,mix(horizon*0.93,cirrus,direct),wisps*0.29*(1.0-night)*smoothstep(0.015,0.26,h));
    vec3 shade = mix(vec3(0.32,0.42,0.53),vec3(0.37,0.27,0.36),dusk);
    vec3 lit = mix(vec3(1.44,1.39,1.26),vec3(1.70,0.72,0.32),dusk);
    vec3 cloud = mix(shade,lit,0.27+0.73*facing);
    cloud += glowC * pow(sd,13.0) * (1.0-mass)*1.3*sunUp;
    cloud = mix(mix(horizon*0.72,cloud,direct),vec3(0.025,0.033,0.057) + vec3(0.09,0.11,0.15)*pow(md,6.0),night);
    col = mix(col,cloud,mass*smoothstep(0.009,0.14,h)*0.91);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1300, 32, 16), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, uniforms };
}
