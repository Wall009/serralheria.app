// Dados de EXEMPLO para testar localmente: node seed.js  (não usar em produção)
const zlib=require('zlib');
const base='http://localhost:'+(process.env.PORT||3000);
const post=(u,b)=>fetch(base+u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());
function png(r,g,bl){const w=96,h=72,raw=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++){raw[y*(w*3+1)]=0;for(let x=0;x<w;x++){const o=y*(w*3+1)+1+x*3;raw[o]=r+x%20;raw[o+1]=g+y%20;raw[o+2]=bl}}
 const crc=b=>{let c,t=[];for(let n=0;n<256;n++){c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}let x=0xffffffff;for(const v of b)x=t[(x^v)&255]^(x>>>8);return(x^0xffffffff)>>>0};
 const ch=(ty,d)=>{const l=Buffer.alloc(4);l.writeUInt32BE(d.length);const td=Buffer.concat([Buffer.from(ty),d]);const c=Buffer.alloc(4);c.writeUInt32BE(crc(td));return Buffer.concat([l,td,c])};
 const ih=Buffer.alloc(13);ih.writeUInt32BE(w,0);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;
 return 'data:image/png;base64,'+Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),ch('IHDR',ih),ch('IDAT',zlib.deflateSync(raw)),ch('IEND',Buffer.alloc(0))]).toString('base64')}
(async()=>{
 const F=[['Pedro','Serralheiro'],['Carlos','Soldador'],['João','Serralheiro'],['Lucas','Soldador'],['Marcos','Encarregado']];
 for(const [nome,funcao] of F)await post('/api/cad/funcionarios',{nome,funcao});
 for(const [nome,categoria,unidade] of [['Eletrodo 6013','Consumível de solda','kg'],['Arame MIG','Consumível de solda','kg'],['Chapa 3 mm','Chapa','un'],['Disco de corte 7 pol.','Abrasivo','un'],['Tinta fundo cinza','Pintura','L']])await post('/api/cad/materiais',{nome,categoria,unidade});
 for(const [nome,tipo,patrimonio,situacao] of [['Esmerilhadeira 4½ pol. #1','Elétrica','PAT-0142','Em uso'],['Esmerilhadeira 4½ pol. #2','Elétrica','PAT-0143','Manutenção'],['Máquina de solda MIG','Solda','PAT-0098','Em uso']])await post('/api/cad/equipamentos',{nome,tipo,patrimonio,situacao});
 const V=[['CAM-101','Caminhão'],['CAM-205','Caminhão'],['CAM-310','Caminhão'],['CAC-33','Caçamba'],['CAC-48','Caçamba']];
 for(const [prefixo,tipo] of V)await post('/api/cad/veiculos',{prefixo,tipo});
 const r=a=>a[Math.floor(Math.random()*a.length)],tipos=['Construção','Reparo','Solda'],ser=['Pedro','Carlos','João','Lucas'];
 const ph=[await post('/api/photos',{data:png(120,120,125)}),await post('/api/photos',{data:png(110,150,115)})];
 for(let i=0;i<40;i++){const d=new Date();d.setDate(d.getDate()-i);if(d.getDay()===0)continue;const n=2+Math.floor(Math.random()*5);
  await post('/api/reports',{data:d.toISOString().slice(0,10),turno:'Integral',encarregado:'Marcos',equipe:'Pedro, Carlos, João, Lucas',
   services:Array.from({length:n},(_,j)=>({prefixo:r(V)[0],tipo:r(tipos),descricao:'Serviço de exemplo',serralheiro:r(ser),situacao:Math.random()<.8?'Concluído':'Andamento',fotos:i<4&&j===0?[{id:ph[0].id,tag:'Antes'},{id:ph[1].id,tag:'Depois'}]:[]})),
   materials:[{material:'Eletrodo 6013',qtd:String(1+Math.floor(Math.random()*5)),unidade:'kg',destino:r(V)[0]},{material:'Tinta fundo cinza',nm:true,unidade:'L',destino:r(V)[0]}],
   pedidos:i===0?[{item:'Esmerilhadeira 4½ pol.',qtd:'1',para:'Reparo CAM-101',prioridade:'Urgente'},{item:'Luva de raspa',qtd:'6 pares',para:'Equipe',prioridade:'Normal'}]:[]})}
 console.log('ok')})();
