// Categorias de produtos (ordem = ordem de exibição na lista)
const CATS = ['🍎 Frutas e verduras', '🥩 Carnes e peixes', '🧀 Frios e laticínios', '🍞 Padaria', '🥫 Mercearia',
  '🧊 Congelados', '🥤 Bebidas', '🧽 Limpeza', '🧴 Higiene', '💊 Suplementos', '📦 Outros'];
const OUTROS = CATS[CATS.length - 1];

// Palavras-chave por categoria. A primeira regra que casar vence, por isso as mais específicas vêm antes.
const CAT_RULES = [
  [9, 'whey,creatina,glutamina,suplemento,proteina,protein,bcaa,vitamina,multivitaminico,omega 3,omega-3,colageno,magnesio,zinco,pre-treino,pre treino,albumina,hipercalorico,termogenico,beta-alanina,cafeina em capsula,melatonina'],
  [7, 'agua sanitaria,amaciante,desinfetante,detergente,esponja,sabao,saco de lixo,sacos de lixo,papel aluminio,papel toalha,guardanapo,alcool,vassoura,rodo,multiuso,limpador,lustra moveis,cloro,filme pvc,palha de aco,carvao,inseticida,pano'],
  [8, 'papel higienico,algodao,condicionador,desodorante,escova de dente,fio dental,fralda,pasta de dente,creme dental,sabonete,shampoo,xampu,absorvente,cotonete,lenco,barbeador,aparelho de barbear,protetor solar,hidratante,enxaguante'],
  [5, 'sorvete,congelado,congelada,hamburguer,lasanha,pizza,nuggets,batata frita,polpa,acai,pao de queijo,picole,gelo'],
  [4, 'batata palha,leite condensado,leite em po,leite de coco,creme de leite,chocolate em po,extrato de tomate,molho de tomate,milho de pipoca,farinha,caldo,atum,sardinha,acucar,adocante,amendoim,arroz,aveia,azeite,azeitona,biscoito,bolacha,cafe,canela,cereal,cha,chocolate,cuscuz,ervilha,feijao,fermento,gelatina,geleia,goiabada,granola,grao-de-bico,grao de bico,ketchup,lentilha,macarrao,maionese,mel,milho,molho,mostarda,oleo,oregano,pimenta,pipoca,polvilho,sal,tapioca,tempero,vinagre,castanha,nozes,uva passa,aveia,quinoa,linhaca,chia,achocolatado,leite de amendoas'],
  [3, 'pao,torrada,bisnaguinha,bolo,rosca,croissant,broa'],
  [6, 'agua,cerveja,refrigerante,suco,vinho,energetico,whisky,vodka,cachaca,isotonico,kombucha,espumante'],
  [1, 'carne,frango,file,figado,bacon,linguica,camarao,peixe,picanha,alcatra,costela,patinho,coxa,sobrecoxa,salmao,tilapia,bife,porco,lombo,musculo,acem,maminha,fraldinha,cupim,pernil,bisteca,calabresa'],
  [2, 'leite,iogurte,queijo,mussarela,muçarela,presunto,mortadela,peito de peru,salsicha,manteiga,margarina,requeijao,cream cheese,ovos,ovo,salame,nata,coalhada,ricota,parmesao'],
  [0, 'abacate,abacaxi,abobora,abobrinha,alface,alho,alho-poro,banana,batata,batata-doce,berinjela,beterraba,brocolis,cebola,cebolinha,cenoura,chuchu,coentro,couve,couve-flor,erva-doce,gengibre,laranja,limao,maca,mamao,manga,maracuja,melancia,melao,morango,pepino,pera,pimentao,repolho,rucula,salsinha,tomate,uva,kiwi,mandioca,aipim,macaxeira,inhame,quiabo,vagem,espinafre,agriao,rabanete,hortela,manjericao,ameixa,caqui,goiaba,tangerina,mexerica,cheiro-verde,cheiro verde,salada,fruta,verdura,legume,cogumelo,champignon,milho verde,limao'],
];
const catNorm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const CAT_RX = CAT_RULES.map(([i, ks]) => [CATS[i], new RegExp(`(^|[ -])(${ks.split(',').map(k => catNorm(k)).join('|')})(s|es)?($|[ -])`)]);

function guessCat(name) {
  const n = catNorm(name);
  for (const [c, rx] of CAT_RX) if (rx.test(n)) return c;
  return OUTROS;
}
