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
const catRx = (nomes, regras) => regras.map(([i, ks]) => [nomes[i], new RegExp(`(^|[ -])(${ks.split(',').map(k => catNorm(k)).join('|')})(s|es)?($|[ -])`)]);

const CAT_RX = catRx(CATS, CAT_RULES);

// Categorias das listas de lembretes (natação, viagem...)
const LEMB_CATS = ['👕 Roupas', '🧴 Higiene', '💊 Remédios', '📄 Documentos', '🔌 Eletrônicos', '🧸 Crianças', '🏊 Esporte', OUTROS];
const LEMB_RULES = [
  [6, 'touca,oculos de natacao,sunga,maio,biquini,roupa de banho,prancha,nadadeira,pe de pato,boia,espaguete,protetor de ouvido,tampao de ouvido,bola,raquete,chuteira,caneleira,joelheira,luva,kimono,quimono,colchonete,squeeze,bicicleta,capacete,patins'],
  [4, 'carregador,celular,cabo,fone,fones,fone de ouvido,fones de ouvido,notebook,tablet,camera,power bank,powerbank,bateria,pilha,adaptador,extensao,kindle,relogio,caixa de som,videogame'],
  [3, 'documento,documentos,rg,cpf,cnh,identidade,passaporte,carteira,carteirinha,cartao,cartoes,dinheiro,passagem,passagens,reserva,ingresso,seguro,certidao,visto,plano de saude'],
  [5, 'fralda,lenco umedecido,lencos umedecidos,mamadeira,chupeta,brinquedo,carrinho,cadeirinha,naninha,pomada de assadura,babador,papinha,livro de colorir'],
  [2, 'remedio,termometro,curativo,band-aid,bandaid,antialergico,dipirona,paracetamol,ibuprofeno,soro,vitamina,primeiros socorros,bombinha,antisseptico,receita'],
  [1, 'toalha,escova de dente,escova de cabelo,escova,pente,pasta de dente,creme dental,fio dental,sabonete,shampoo,xampu,condicionador,desodorante,protetor solar,repelente,hidratante,perfume,barbeador,absorvente,cotonete,maquiagem,necessaire,papel higienico,lenco'],
  [0, 'roupa,roupao,camiseta,camisa,calca,short,bermuda,cueca,calcinha,sutia,meia,pijama,casaco,jaqueta,blusa,moletom,vestido,saia,sapato,tenis,chinelo,sandalia,bone,chapeu,cinto,oculos de sol,gorro,cachecol'],
];
const LEMB_RX = catRx(LEMB_CATS, LEMB_RULES);

function guessCat(name, regras = CAT_RX) {
  const n = catNorm(name);
  for (const [c, rx] of regras) if (rx.test(n)) return c;
  return OUTROS;
}
