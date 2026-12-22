import * as THREE from './three.js';

// Short-range screen-space contact shading. Reuse the main camera's depth
// buffer so the crowd, hanging cloth and stalls need only one geometry pass.
export class ContactShading {
  constructor(renderer) {
    this.available = renderer.extensions.has('EXT_color_buffer_float');
    this.target = null;
    this.size = new THREE.Vector2();
    this.uniforms = {
      colorMap:{value:null}, depthMap:{value:null}, projectionScale:{value:new THREE.Vector2()},
      nearFar:{value:new THREE.Vector2()}
    };
    const material = new THREE.ShaderMaterial({
      uniforms:this.uniforms, depthTest:false, depthWrite:false,
      vertexShader:`
        varying vec2 screenUV;
        void main() {
          screenUV=position.xy*0.5+0.5;
          gl_Position=vec4(position.xy,0.0,1.0);
        }`,
      fragmentShader:`
        uniform sampler2D colorMap,depthMap;
        uniform vec2 projectionScale,nearFar;
        varying vec2 screenUV;
        vec3 viewPosition(vec2 uv) {
          float depth=texture2D(depthMap,uv).x;
          float eye=nearFar.x*nearFar.y/(nearFar.y-depth*(nearFar.y-nearFar.x));
          return vec3((uv*2.0-1.0)/projectionScale,-1.0)*eye;
        }
        void main() {
          vec3 color=texture2D(colorMap,screenUV).rgb;
          vec3 p=viewPosition(screenUV);
          vec3 n=cross(dFdx(p),dFdy(p));
          n*=inversesqrt(max(dot(n,n),1e-12));
          if (p.z>-45.0) {
            // A spiral disk in view-space metres. Reject samples from a
            // different depth layer to keep sky and roof silhouettes clean.
            vec2 scale=projectionScale/max(-2.0*p.z,0.01);
            float occ=0.0;
            for (int i=0; i<10; i++) {
              float s=(float(i)+0.5)/10.0;
              vec2 dir=vec2(cos(float(i)*2.39996),sin(float(i)*2.39996));
              vec2 uv=clamp(screenUV+dir*scale*(0.075+0.74*s),0.0,1.0);
              vec3 delta=viewPosition(uv)-p;
              float len=length(delta);
              float bias=0.012-0.00045*p.z;
              occ+=max(dot(n,delta)-bias,0.0)/max(0.03,len)*(1.0-smoothstep(0.18,0.92,len));
            }
            color*=1.0-min(occ*0.14,0.30)*(1.0-smoothstep(21.0,45.0,-p.z));
          }
          gl_FragColor=vec4(color,1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0],3));
    this.scene=new THREE.Scene();
    const quad=new THREE.Mesh(geometry,material); quad.frustumCulled=false; this.scene.add(quad);
    this.camera=new THREE.Camera();
  }
  resize(renderer,enabled) {
    if (!this.available || !enabled) {
      if (this.target) { this.target.dispose(); this.target=null; this.uniforms.colorMap.value=this.uniforms.depthMap.value=null; }
      return;
    }
    renderer.getDrawingBufferSize(this.size);
    if (!this.target) {
      const depth=new THREE.DepthTexture(this.size.x,this.size.y,THREE.UnsignedIntType);
      this.target=new THREE.WebGLRenderTarget(this.size.x,this.size.y,{
        type:THREE.HalfFloatType, depthTexture:depth, samples:Math.min(2,renderer.capabilities.maxSamples)
      });
      this.uniforms.colorMap.value=this.target.texture; this.uniforms.depthMap.value=depth;
    } else this.target.setSize(this.size.x,this.size.y);
  }
  render(renderer,scene,camera) {
    if (!this.target) { renderer.render(scene,camera); return; }
    const projection=camera.projectionMatrix.elements;
    this.uniforms.projectionScale.value.set(projection[0],projection[5]);
    this.uniforms.nearFar.value.set(camera.near,camera.far);
    renderer.setRenderTarget(this.target);
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
    renderer.render(this.scene,this.camera);
  }
}
