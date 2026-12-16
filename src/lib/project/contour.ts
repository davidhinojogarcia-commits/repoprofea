import type {Point} from './compare';

// Connected light region bounded by dark linework. Ignore coloured annotations.
// Only propose a rectangle when the region actually fills its oriented envelope.
export function detectPanel(image:Pick<ImageData,'width'|'height'|'data'>,[nx,ny]:Point):Point[]|null {
 const {width:w,height:h,data}=image;
 const x=Math.floor(nx*w),y=Math.floor(ny*w);
 if(x<1||y<1||x>=w-1||y>=h-1)return null;
 const margin=Math.min(2,Math.floor(w/1000));
 const n=w*h,limit=Math.ceil(n/3),visited=new Uint8Array(n),queue=new Int32Array(limit+4);
 const left=new Int32Array(h).fill(w),right=new Int32Array(h).fill(-1);
 let count=0;
 function add(i:number){
   if(visited[i])return;
   visited[i]=1;
   const k=i*4;
   // Bridge sub-pixel breaks where annotations cross a line in a high-resolution render.
   for(let dy=-margin;dy<=margin;dy++)for(let dx=-margin;dx<=margin;dx++){
     const pixel=k+4*(dx+dy*w);
     if(Math.max(data[pixel],data[pixel+1],data[pixel+2])<218)return;
   }
   queue[count++]=i;
 }
 add(y*w+x);
 for(let i=0;i<count;i++){
   const j=queue[i],u=j%w,v=Math.floor(j/w);
   if(u===0||u===w-1||v===0||v===h-1||count>=limit)return null;
   left[v]=Math.min(left[v],u);right[v]=Math.max(right[v],u);
   add(j+1);add(j-1);add(j-w);add(j+w);
 }
 if(count<400)return null;
 const edge:Point[]=[];
 for(let v=0;v<h;v++)if(right[v]>=0)edge.push([left[v],v],[right[v],v]);
 let best=Infinity,box:Point[]=[];
 for(let a=0;a<180;a++){
   const cos=Math.cos(a*Math.PI/360),sin=Math.sin(a*Math.PI/360);
   let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
   for(const [u,v] of edge){
     const horizontal=u*cos+v*sin,vertical=v*cos-u*sin;
     l=Math.min(l,horizontal);r=Math.max(r,horizontal);t=Math.min(t,vertical);b=Math.max(b,vertical);
   }
   const area=(r-l+1)*(b-t+1);
   if(area>=best)continue;
   best=area;
   const pad=margin*(Math.abs(cos)+Math.abs(sin));
   l-=pad;r+=pad;t-=pad;b+=pad;
   box=[[l,t],[r,t],[r,b],[l,b]].map(([u,v])=>[(u*cos-v*sin)/w,(u*sin+v*cos)/w]);
 }
 if(count/best<0.96||box.some(([u,v])=>u<0||v<0||u>1||v>h/w))return null;
 return box;
}
