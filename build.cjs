const fs=require('node:fs'),path=require('node:path');
const src=path.join(__dirname,'src');
const out=path.join(__dirname,'web');
const {icons,logo,credits}=require('./src/resources.json');
const read=f=>fs.readFileSync(path.join(src,f),'utf8');
const dicom2h5=path.join(src,'4DFlow_Dicom2H5');
const converter=path.join(dicom2h5,'src/dicom2h5/converter.py');
if(!fs.existsSync(converter))throw Error('Run git submodule update --init before building.');
const styles=['viewer','workspace','roi','lines2d','entry','plane2d'];
const scripts=['volume','review','penguin','mip','render3d','lines2d','auto-lines','offline','source','marks','roi','channels','planes','display','plane3d','plane2d','mpr','preload','h5','series','input','interact','drop'];
const join=(names,ext)=>names.map(name=>read(name+'.'+ext)).join('\n');
const parts={
 PARSER:read('dicomParser.min.js').split('//# sourceMappingURL')[0],
 PENGUIN:logo,
 STYLE:join(styles,'css'),
 APP:'const dcmDict='+read('dictionary.json')+';\n'+join(scripts,'js'),
 NOTICES:[fs.readFileSync(path.join(__dirname,'LICENSE'),'utf8'),'Dicom2H5\n'+fs.readFileSync(path.join(dicom2h5,'LICENSE'),'utf8').trim(),...credits].join('\n\n')
};
const html=read('template.html')
 .replace(/\{\{(\w+)\}\}/g,(_,key)=>icons[key])
 .replace(/@@(\w+)@@/g,(_,key)=>parts[key]);
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'index.html'),html);
fs.cpSync(converter,path.join(out,'vendor/dicom2h5/converter.py'));
for(const file of ['vendor/pyodide','vendor/h5/h5wasm.js','browser_reader.py','dicom-worker.js','dicomParser.min.js','h5-worker.js']){
 fs.cpSync(path.join(src,file),path.join(out,file),{recursive:true});
}
