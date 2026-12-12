// Project a tube around a (2,3) torus knot, with a local orthonormal frame.
// Depth-sorted quadrilaterals keep the crossings visible in either theme.
function drawKnot(canvas) {
  if(!canvas) return;
  const ctx = canvas.getContext('2d'), turn=2*Math.PI, n=240, m=28;
  const dark = document.documentElement.dataset.theme==='dark';
  const line=dark?'#84a6ff':'#315fe0', surface=dark?'#121829':'#ffffff';
  const unit = a => a.map(v=>v/Math.hypot(...a));
  const cross = ([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
  const center = t=>[Math.sin(t)+2*Math.sin(2*t),Math.cos(t)-2*Math.cos(2*t),-Math.sin(3*t)];
  const project = ([x,y,z])=>{
    const a=x*.97+y*.243, b=y*.97-x*.243;
    return [560+145*a,218+60*(b*.92-z*.392),.392*b+.92*z];
  };
  const grid=Array.from({length:n},(_,i)=>{
    const t=turn*i/n, p=center(t), diff=center(t+.0001).map((x,k)=>x-center(t-.0001)[k]);
    const a=unit(cross(diff,[0,0,1])), b=unit(cross(diff,a));
    return Array.from({length:m},(_,j)=>{
      const angle=turn*j/m;
      return project(p.map((v,k)=>v+.51*(Math.cos(angle)*a[k]+Math.sin(angle)*b[k])));
    });
  });
  let faces=[];
  for (let i=0;i<n;i++) for(let j=0;j<m;j++){
    const a=grid[i], b=grid[(i+1)%n], k=(j+1)%m;
    const pts=[a[j],b[j],b[k],a[k]];
    faces.push([pts.reduce((s,x)=>s+x[2],0)/4,pts,i,j]);
  }
  ctx.clearRect(0,0,1120,410);
  const move=p=>ctx.moveTo(p[0],p[1]), to=p=>ctx.lineTo(p[0],p[1]);
  for(const [z,pts,i] of faces.sort((a,b)=>a[0]-b[0])){
    ctx.beginPath(); move(pts[0]);pts.slice(1).forEach(to);ctx.closePath();
    ctx.fillStyle=surface;ctx.fill();ctx.lineWidth=.66;ctx.strokeStyle=surface;ctx.stroke();
    ctx.beginPath();move(pts[0]);to(pts[1]);if(i%2===0){move(pts[0]);to(pts[3]);}
    ctx.strokeStyle=line;ctx.lineWidth=1.65;ctx.globalAlpha=.78+z*.105;ctx.stroke();ctx.globalAlpha=1;
  }
}
