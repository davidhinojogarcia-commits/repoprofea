// Some signed PDFs expose each table cell separately, with no logical line endings.
export function projectLines(items: {str?:string; transform?:number[]}[]) {
  const groups:{y:number; cells:{x:number;value:string}[]}[]=[];
  const cells=items.flatMap(({str,transform:t})=>str?.trim() && t && Number.isFinite(t[5])
    ? [{x:t[4],y:t[5],value:str.trim()}] : []);
  for(const cell of cells.sort((a,b)=>b.y-a.y)){
    let group=groups.at(-1);
    if(!group || group.y-cell.y>4) groups.push(group={y:cell.y,cells:[]});
    group.cells.push(cell);
  }
  return groups.map(g=>g.cells.sort((a,b)=>a.x-b.x).map(c=>c.value).join(' ').replace(/\s+/g,' ')).join('\n');
}
