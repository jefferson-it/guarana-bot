'use strict';
const {randomInt}=require('node:crypto');
const COMMANDS=['ajuda','dado','moeda','sortear','escolher'];
function commandReply(name,args,draw=randomInt,{gateway=false,direct=true}={}){
 if(name==='ajuda')return [
  '🐺 Opa, meu parça! Como posso ajudar?',
  '',
  '**📚 Ajuda e informações**',
  '/faq [pergunta] — tire dúvidas sobre o ITA.',
  '/faq lista — veja as categorias do FAQ.',
  '/novidades — confira as atualizações.',
  '/guarana [mensagem] — fale com minha IA.',
  ...(direct&&!gateway?['No privado, você também pode conversar sem comandos.']:[]),
  '',
  '**🎲 Diversão**',
  '/dado [lados] — role um dado.',
  '/moeda — cara ou coroa.',
  '/sortear A | B — faça um sorteio.',
  '/escolher A | B — escolha uma opção.',
  '/piada — conte uma piada.',
  '/historia — crie uma história curta.',
  '',
  '💡 Use /ajuda sempre que precisar.'
 ].join('\n');
 if(name==='moeda')return args.length?'🪙 **Como jogar cara ou coroa?**\n\nUse /moeda sem argumentos.':(draw(2)===0?'Cara! 🪙':'Coroa! 🪙');
 if(name==='dado'){
  const raw=args.join(' ').trim()||'6';
  if(!/^\d{1,4}$/.test(raw)||Number(raw)<2||Number(raw)>1000)return '🎲 **Quantidade de lados inválida.**\n\nEscolha de 2 a 1000 lados.\n\nExemplo: /dado 20';
  return '🎲 '+draw(1,Number(raw)+1)+' (d'+Number(raw)+')';
 }
 if(['sortear','escolher'].includes(name)){
  const items=args.join(' ').split('|').map(s=>s.trim()).filter(Boolean);
  if(items.length<2||items.length>20||items.some(s=>s.length>100||/ita_bot_[a-f0-9]{64}|https?:|[\u0000-\u001f]/i.test(s)))return '🎲 **Separe de 2 a 20 opções curtas por |.**\n\nExemplo: /sortear Pizza | Hambúrguer | Açaí';
  return (name==='sortear'?'🎉 **Resultado do sorteio**':'🐺 **Minha escolha**')+'\n\n'+items[draw(items.length)];
 }
 return null;
}
module.exports={COMMANDS,commandReply};
