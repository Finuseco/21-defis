const path = require('node:path');
const QR = require('qrcode');
const bwip = require('bwip-js');
const PDF = require('pdfkit');

const roles = {
  membre:'Membre', depute:'Député', gouverneur:'Gouverneur',
  coordinateur:'Coordinateur provincial', candidat:'Candidat à la présidentielle'
};
const etats = { en_attente:'En attente de validation', valide:'Adhésion validée', refuse:'Adhésion refusée',
  suspendu:'Adhésion suspendue', bloque:'Compte bloqué', supprime:'Compte supprimé' };
const logo = path.join(__dirname,'..','public','images','logo-cdd-asbl.png');
const colors = { navy:'#0b1a52', blue:'#1f3a9c', yellow:'#f7d618', red:'#ce1126', muted:'#465477' };
const displayDate = value => value ? new Intl.DateTimeFormat('fr-CD',{dateStyle:'long',timeZone:'Africa/Kinshasa'}).format(new Date(value)) : 'Non renseignée';

module.exports = function createFiche({ q1, user, send, fail, hmac, same, limited, siteUrl, contact }) {
  const token = numero => hmac('fiche-v1:' + numero);
  async function fiche(req,res) {
    const m = await user(req);
    if (!m) { fail(res,401,'Connectez-vous pour accéder à votre fiche.'); return null; }
    const record = await q1(`SELECT m.numero::text,m.prenom,m.nom,m.postnom,m.province,m.nationalite,m.grade,m.statut,m.cree_le,
        n.titre,n.province AS province_relais,n.territoire,n.commune
      FROM membres m LEFT JOIN nominations_relais n ON n.membre_id=m.id AND n.fin_le IS NULL
      WHERE m.id=$1 AND m.statut NOT IN ('suspendu','bloque','supprime')`, [m.id]);
    if (!record) { fail(res,401,'Fiche indisponible.'); return null; }
    const url = new URL('/verifier-fiche.html',siteUrl);
    url.hash = new URLSearchParams({numero:record.numero,code:token(record.numero)}).toString();
    const [qr, barcode] = await Promise.all([
      QR.toBuffer(url.href,{width:260,margin:3,errorCorrectionLevel:'M'}),
      bwip.toBuffer({bcid:'code128',text:record.numero,scale:3,height:13,paddingwidth:16,paddingheight:8,backgroundcolor:'FFFFFF'})
    ]);
    return {
      numero:record.numero, prenom:record.prenom, nom:record.nom, postnom:record.postnom,
      etat:etats[record.statut], grade:roles[record.grade], fonction:record.titre,
      province:record.province_relais || record.province || 'Non renseignée',
      zone:[record.territoire,record.commune].filter(Boolean).join(' · '),
      nationalite:record.nationalite || 'Non renseignée', inscription:displayDate(record.cree_le),
      edition:displayDate(Date.now()), domaine:new URL(siteUrl).hostname,
      contact, qr, barcode
    };
  }
  const fields = f => [
    ['Nom',f.nom],['Prénom',f.prenom],['Postnom',f.postnom || '—'],
    ['Numéro de membre',f.numero],['Province',f.province],['Nationalité',f.nationalite],
    ['Statut',f.etat],['Grade',f.grade],['Fonction',f.fonction || '—'],['Territoire / commune',f.zone || '—'],
    ['Date d’adhésion',f.inscription],['Date d’édition',f.edition]
  ];

  function pdf(f) {
    return new Promise((resolve,reject) => {
      const doc = new PDF({ size:'A4', margin:44, info:{Title:'Fiche d’adhésion CDD ASBL',Author:'CDD ASBL'} });
      const chunks=[];
      doc.on('data', chunk=>chunks.push(chunk));
      doc.on('end', ()=>resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.rect(0,0,595.28,153).fill(colors.navy);
      doc.rect(0,153,198.43,5).fill(colors.blue);
      doc.rect(198.43,153,198.43,5).fill(colors.yellow);
      doc.rect(396.86,153,198.42,5).fill(colors.red);
      doc.image(logo,44,37,{fit:[76,76]});
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(28).text('CDD ASBL',133,44);
      doc.font('Helvetica').fontSize(12).text('Citoyen pour le développement durable',133,80);
      doc.fontSize(10).text([f.domaine,f.contact].filter(Boolean).join('  |  '),133,104,{width:415,lineBreak:false});
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(25).text('Fiche d’adhésion',44,186);
      doc.font('Helvetica').fontSize(11).fillColor(colors.muted).text('Informations enregistrées à la date d’édition.',44,221);
      const list=fields(f);
      for(let i=0;i<list.length;i++) {
        const [label,value]=list[i];
        const x=44+(i%2)*260, y=252+Math.floor(i/2)*58;
        doc.roundedRect(x,y,246,50,7).fill('#f0f4fd');
        doc.fillColor(colors.muted).font('Helvetica-Bold').fontSize(9).text(label,x+12,y+9,{width:222});
        doc.fillColor(colors.navy).font('Helvetica').fontSize(12).text(value,x+12,y+24,{width:222,height:25,ellipsis:true});
      }
      doc.moveTo(44,613).lineTo(551,613).lineWidth(1).stroke('#d7e0f4');
      doc.image(f.qr,48,633,{fit:[107,107]});
      doc.image(f.barcode,241,648,{fit:[303,54],align:'center'});
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(13).text(f.numero,241,708,{width:303,align:'center'});
      doc.font('Helvetica').fontSize(9).fillColor(colors.muted).text('Vérifier le statut actuel',44,746,{width:120,align:'center'});
      doc.fontSize(9).text('Document interne au CDD ASBL · République démocratique du Congo',44,784,{width:507,align:'center'});
      doc.end();
    });
  }

  return {
    'GET /api/moi/fiche': async (req,res) => {
      const f = await fiche(req,res);
      if (!f) return;
      const {qr,barcode,...data}=f;
      send(res,200,{...data,champs:fields(f),qr:'data:image/png;base64,'+qr.toString('base64'),barcode:'data:image/png;base64,'+barcode.toString('base64')});
    },
    'GET /api/moi/fiche.pdf': async (req,res) => {
      const f=await fiche(req,res);
      if (!f) return;
      const body=await pdf(f);
      res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="CDD-fiche-${f.numero}.pdf"`,
        'Content-Length':body.length,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
      res.end(body);
    },
    'POST /api/fiche/verifier': async (req,res,d,url,ip) => {
      const n=String(d.numero ?? '');
      if (limited('fiche-verifier:'+ip,30)) return fail(res,429,'Réessayez dans une minute.');
      if (!/^\d{1,18}$/.test(n) || (typeof d.code!=='string' || !/^[a-f0-9]{64}$/.test(d.code)) || !same(d.code,token(n)))
        return fail(res,404,'Fiche introuvable ou code invalide.');
      const record=await q1(`SELECT m.statut,m.grade,n.titre FROM membres m
        LEFT JOIN nominations_relais n ON n.membre_id=m.id AND n.fin_le IS NULL WHERE m.numero=$1`,[n]);
      if (!record) return fail(res,404,'Fiche introuvable ou code invalide.');
      send(res,200,{numero:n,etat:etats[record.statut],grade:record.statut==='valide' ? roles[record.grade] : null,
        fonction:record.statut==='valide' ? record.titre : null});
    }
  };
};
