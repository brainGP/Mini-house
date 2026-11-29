import { spawn } from 'node:child_process';
import net from 'node:net';

const production=process.argv.includes('--production');
// Fail before spawning children; never kill the process already using a port.
async function portProblem(port){
  return new Promise(resolve=>{
    const probe=net.createServer();
    probe.once('error',error=>resolve({port,code:error.code}));
    probe.listen({port,host:'0.0.0.0',exclusive:true},()=>probe.close(()=>resolve(null)));
  });
}
const problems=(await Promise.all([portProblem(Number(process.env.PORT||8080)),portProblem(3000)])).filter(Boolean);
if(problems.length){
  for(const {port,code} of problems){
    console.error(code==='EADDRINUSE'?`[Smart House] ${port} порт аль хэдийн ашиглагдаж байна.`:`[Smart House] ${port} порт нээж чадсангүй (${code}).`);
  }
  if(problems.some(p=>p.code==='EADDRINUSE')){
    console.error('Smart House өмнө нь асаасан бол http://localhost:3000 хаягийг нээнэ үү.');
    console.error('Дахин асаах бол өмнөх серверийн terminal дээр Ctrl+C дараад npm run dev ажиллуулна уу.');
  }
  process.exit(1);
}
let stopping = false;
const jobs = [
  ['API', ['server/index.js']],
  ['Next.js', ['node_modules/next/dist/bin/next', production?'start':'dev', '--hostname', '0.0.0.0']],
];
const children = jobs.map(([name, args]) => {
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
  child.on('error', error => { console.error(`[${name}] ${error.message}`); stop(1); });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`[${name}] exited (${signal || code}); stopping the other dev process.`);
      stop(code || 1);
    }
  });
  return child;
});

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode=code;
  for (const child of children) if (child.exitCode === null) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 100).unref();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
