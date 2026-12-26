// The intro's stripes (issue #176): light rays that open behind the splash logo,
// turn faster and faster, gather in the middle and flash as the window lands.
// One WebGL pass with premultiplied alpha, drawn over the blurred desktop.

/** The styles, in the order of the shader's u_mode. Values are 0 to 1, except count. */
const STYLES = {
  silk: { mode: 0, blur: 0.55, bloom: 0.6, count: 14, grad: 0.85 },
  ribbons: { mode: 1, blur: 0.35, bloom: 0.55, count: 12, grad: 0.9 },
  glass: { mode: 2, blur: 0.25, bloom: 0.55, count: 12, grad: 0.85 },
  pixels: { mode: 3, blur: 0.5, bloom: 0.45, count: 14, grad: 0.7 },
  warp: { mode: 4, blur: 0.3, bloom: 0.65, count: 12, grad: 0.85 },
};
/** Which styles each skin can get; one is picked at random. */
export const STRIPES_BY_SKIN = { default: ["silk", "glass"], frutiger: ["ribbons"], gradients: ["warp"], pc98: ["pixels"] };

const FRAG = `precision highp float;
uniform vec2 u_res; uniform float u_mode,u_t,u_phase,u_open,u_out,u_gather,u_flash,u_blur,u_bloom,u_count,u_grad;
uniform vec3 u_s1,u_s2,u_s3,u_s4,u_a1,u_a3,u_a4;
#define TAU 6.2831853
float hash(float n){n=floor(n*8.+.5)/8.;return fract(sin(n*127.1+3.7)*43758.5453);}
float hash2(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
float bayer2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
float bayer(vec2 a){return bayer2(.25*a)*.0625+bayer2(.5*a)*.25+bayer2(a);}
vec3 screen(vec3 a,vec3 b){return 1.-(1.-clamp(a,0.,1.))*(1.-clamp(b,0.,1.));}
// x in stripe units. .x = blurred body, .y = wide bloom halo
vec2 band(float x,float w,float s){float d=abs(fract(x)-.5);
  float e=1.-smoothstep(.3,.5,d); // zero at the cell edge, where the color changes
  return vec2(1.-smoothstep(max(0.,w-s),w+s,d),exp(-d*d/(.03+w*w*1.6)))*e;}
vec3 ramp(float h){h=fract(h)*4.;
  if(h<1.)return mix(u_a1,u_a4,h); if(h<2.)return mix(u_a4,u_s4,h-1.);
  if(h<3.)return mix(u_s4,u_a3,h-2.); return mix(u_a3,u_a1,h-3.);}
vec3 gradient(vec2 p,float t){
  vec2 q=p+.22*vec2(sin(p.y*2.3+t*.5),cos(p.x*2.1-t*.4));
  vec3 c=mix(u_s2,u_s1,smoothstep(.1,1.15,length(q)));
  c=mix(c,u_s3,.62*exp(-3.2*dot(q-vec2(-.55+.2*sin(t*.31),.32+.12*cos(t*.4)),q-vec2(-.55+.2*sin(t*.31),.32+.12*cos(t*.4)))));
  c=mix(c,u_a3,.5*exp(-4.*dot(q-vec2(.62+.15*cos(t*.27),-.3+.15*sin(t*.35)),q-vec2(.62+.15*cos(t*.27),-.3+.15*sin(t*.35)))));
  c=mix(c,u_a1,.5*exp(-4.5*dot(q-vec2(.5+.1*sin(t*.4),.42),q-vec2(.5+.1*sin(t*.4),.42))));
  c=mix(c,u_a4,.28*exp(-6.*dot(q-vec2(-.7,-.42+.1*sin(t*.5)),q-vec2(-.7,-.42+.1*sin(t*.5)))));
  return c;}
void main(){
  vec2 frag=gl_FragCoord.xy; float t=u_t, px=0.;
  if(u_mode==3.){px=max(2.,floor(u_res.y/190.));frag=(floor(frag/px)+.5)*px;}
  vec2 p=(frag-.5*u_res)/u_res.y; float r=length(p),a=atan(p.y,p.x),A=a/TAU,n=u_count;
  float far=.5*length(u_res)/u_res.y;
  float s=mix(.012,.34,u_blur); float ph=u_phase; vec2 b;
  vec3 light=vec3(0.),halo=vec3(0.);
  if(u_mode==0.){ // silk rays
    float x=(A+ph)*n, y=(A-ph*.6)*(n-5.)+.3; float i=mod(floor(x)+.5,n)-.5,j=mod(floor(y)+.5,n-5.)-.5;
    b=band(x,.17+.1*hash(i),s); vec2 c=band(y,.2+.12*hash(j+9.),s*1.3);
    float f=.45+.55*sin(t*(.5+hash(i))+hash(i+4.)*TAU)*.5+.27;
    vec3 k1=ramp(i/n+t*.04),k2=ramp(j/(n-5.)+.4-t*.03);
    light=k1*b.x*f*.62+k2*c.x*.3; halo=k1*b.y*f*.5+k2*c.y*.25;
  } else if(u_mode==1.){ // ribbons
    float m=max(3.,floor(n*.42+.5));
    for(int q=0;q<3;q++){ float z=float(q);
      float wv=smoothstep(0.,.7,r)*((.62-.1*z)*sin(r*(3.1+z*.8)-t*(1.+.25*z)+z*2.1)+.12*sin(r*6.-t*1.5+z))+r*.9;
      float x=(A+ph*(1.-.32*z))*m+wv*m*.32+z*.31, i=mod(floor(x)+.5,m)-.5, w=(.23+.07*sin(r*4.+i*2.+t))*(1.-.2*z);
      vec2 c=band(x,w,s*.62); float d=fract(x)-.5;
      float edge=exp(-pow((d-w*.8)/(.018+s*.1),2.));
      vec3 k=ramp((i+z*.37)/m+r*.45+z*.2);
      light+=(k*c.x*(.25+.75*smoothstep(-w,w,d))+vec3(1.)*edge*.22)*(.8-.16*z); halo+=k*c.y*.24; }
  } else if(u_mode==2.){ // glass blades
    float x=(A+ph)*n+.12*sin(r*3.-t*.7),y=(A-ph*.45)*(n-3.)+.5; float i=mod(floor(x)+.5,n)-.5;
    float f=fract(x),g=fract(y); float cut=s*.35+.012;
    float blade=pow(f,1.7)*(1.-smoothstep(1.-cut,1.,f)), blade2=pow(1.-g,2.2)*smoothstep(0.,cut,g);
    vec3 k=ramp(f*.55+r*.8+i*.13-t*.09),k2=ramp(g*.6-r*.6+.5+t*.07);
    float glint=exp(-pow((f-1.+cut*1.5)/(.02+s*.12),2.));
    light=k*blade*.78+k2*blade2*.34+vec3(1.)*glint*.4*(.5+.5*sin(t*1.6+i*2.4)); halo=k*(.18+.5*blade);
  } else if(u_mode==3.){ // pixel rays: blur becomes dithering
    float x=(A+ph)*n,i=mod(floor(x)+.5,n)-.5; b=band(x,.24,.05+s); float th=bayer(frag/px);
    float v=b.x*(1.05-.55*r/far)+.3*exp(-r*5.);
    float lv=floor(v*3.+th)/3.; light=mix(mix(u_s3,u_a1,step(.5,lv)),mix(u_a3,u_a4,step(.5,fract(i*.5+.01))),step(.9,lv))*min(1.,lv)*.9;
    halo=u_a1*b.y*.22;
  } else { // warp lines
    float m=n*5.;
    for(int q=0;q<3;q++){ float z=float(q),mm=floor(m*(1.-.27*z));
      float x=(A+ph*(.5+.2*z))*mm+z*.4,i=mod(floor(x)+.5,mm)-.5,h=hash(i+z*61.);
      float dz=fract(.16/(r+.05)*(.5+h)+t*(.35+.55*h)+h*7.);
      float len=smoothstep(0.,.12+s*.5,dz)*smoothstep(.75,.3,dz);
      vec2 c=band(x,.1+.13*h,s*.8); vec3 k=mix(ramp(h+.1*z),vec3(1.),.25);
      float o=len*smoothstep(.04,.34,r)*step(.3,h); light+=k*c.x*o*.85; halo+=k*c.y*o*.3; }
    float x=(A+ph)*max(4.,floor(n*.5)); vec2 c=band(x,.25,.3); light+=u_a1*c.x*.2; halo+=u_a1*c.y*.2;
  }
  // open: the light travels out from the logo. gather: it is pulled back in just before the window lands
  float reach=u_open*(far+.5); float m=1.-smoothstep(reach-.5,reach,r);
  m*=mix(1.,exp(-r*5.5),u_gather);
  float fall=mix(1.12,.6,smoothstep(0.,far,r));
  light*=m*fall; halo*=m*fall*u_bloom*1.15;
  float core=exp(-r*r*(26.-14.*u_gather))*(.35+.75*u_bloom)*(.55+u_gather*.9)*smoothstep(0.,.25,u_open);
  float fl=u_flash*exp(-r*r*5.);
  vec3 bg=mix(u_s1*.72+u_s2*.1,gradient(p,t),u_grad);
  bg*=1.-.42*smoothstep(.45,far,r)*(1.-.4*u_grad);
  if(px>0.){float q=5.;bg=floor(bg*q+bayer(frag/px))/q;}
  vec3 c=screen(bg,light); c=screen(c,halo); c=screen(c,mix(u_a4,vec3(1.),.6)*core); c=screen(c,vec3(1.)*fl);
  c=max(vec3(0.),mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.32)); c=mix(c,c*c*(3.-2.*c),.35);
  float veil=smoothstep(0.,.45,u_open)*.95; float al=clamp(max(veil,max(max(light.r,light.g),light.b)*.9+core+fl),0.,1.);
  al*=u_out; if(px<1.)c+=(hash2(gl_FragCoord.xy)-.5)/170.;
  gl_FragColor=vec4(clamp(c,0.,1.)*al,al);
}`;

const MAX_WIDTH = 1920; // the stripes are soft, so 4K screens don't need every pixel
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Turns so far: starts slowly, builds up until `land`, then coasts to a stop. */
function turns(t, land) {
  const f = (x) => 0.035 * x + 0.16 * (x / land) ** 3;
  if (t <= land) return f(Math.max(0, t));
  return f(land) + ((0.035 + 0.48 / land) * (1 - Math.exp(-1.6 * (t - land)))) / 1.6;
}

/**
 * Sets up the stripes on `canvas`. `css` reads a theme color token, `land` is when
 * the window lands and `fade` how long the stripes linger behind it, in seconds.
 * Returns null without WebGL; the caller then draws a plain veil.
 */
export function createStripes(canvas, { style, css, land, fade }) {
  const g = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!g) return null;
  const program = g.createProgram();
  for (const [type, src] of [[g.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}"], [g.FRAGMENT_SHADER, FRAG]]) {
    const s = g.createShader(type);
    g.shaderSource(s, src); g.compileShader(s); g.attachShader(program, s);
  }
  g.linkProgram(program);
  if (!g.getProgramParameter(program, g.LINK_STATUS)) { console.warn("stripes:", g.getProgramInfoLog(program)); return null; }
  g.useProgram(program);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const a = g.getAttribLocation(program, "a");
  g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0);
  const loc = {};
  const set = (name, v) => {
    const l = (loc[name] ??= g.getUniformLocation(program, "u_" + name));
    if (Array.isArray(v)) g[`uniform${v.length}f`](l, ...v); else g.uniform1f(l, v);
  };
  for (const [k, v] of Object.entries(STYLES[style])) set(k, v);
  for (const [k, token] of [["s1", "--sky1"], ["s2", "--sky2"], ["s3", "--sky3"], ["s4", "--sky4"], ["a1", "--a1"], ["a3", "--a3"], ["a4", "--a4"]]) set(k, rgb(css(token)));

  return {
    /** Draws the stripes `t` seconds after they start. */
    draw(t) {
      const scale = Math.min(devicePixelRatio || 1, MAX_WIDTH / canvas.clientWidth);
      const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      g.viewport(0, 0, w, h);
      set("res", [w, h]);
      set("t", t);
      set("phase", turns(t, land));
      set("open", 1 - (1 - clamp(t / 1.3)) ** 3);
      set("out", 1 - smooth(land + 0.3, land + fade, t));
      set("gather", smooth(land - 0.6, land - 0.03, t) * (1 - smooth(land, land + 0.55, t)));
      set("flash", clamp((t - land + 0.08) / 0.08) * Math.exp(-Math.max(0, t - land) * 4.2) * 0.95);
      g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
      g.drawArrays(g.TRIANGLES, 0, 3);
    },
    /** Frees the GPU memory; nothing draws after this. */
    dispose() { g.getExtension("WEBGL_lose_context")?.loseContext(); canvas.remove(); },
  };
}
