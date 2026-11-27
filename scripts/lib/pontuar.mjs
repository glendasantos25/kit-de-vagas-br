import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { semAcento } from "./texto.mjs";

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const AREAS = JSON.parse(readFileSync(join(RAIZ, "data/areas.json"), "utf8"));
const re = (s) => new RegExp(s, "i");
const diasDesde = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null);

const C = AREAS.comum;
const COMUM = {
  seniExcluir: re(C.estagio ?? C.senioridadeExcluir),
  naoRemoto: re(C.naoRemoto ?? "hibrid|hybrid|presencial|on.?site"),
  remoto: re(C.remoto ?? "remot"),
  niveis: Object.fromEntries(Object.entries(C.niveis).map(([k, v]) => [k, re(v)])),
  lider: re(C.lideranca),
  br: re(C.localBrasil),
  amplo: re(C.localAmplo),
  restrito: re(C.localRestrito),
  eua: re(C.descricaoExigeEUA),
  talentos: re(C.descricaoBancoDeTalentos),
};

export function faixaDe(score) {
  const l = C.limiares;
  if (score >= l.forte) return "forte";
  if (score >= l.bom) return "bom";
  if (score >= l.talvez) return "talvez";
  return "baixa";
}

// config: { areas: ["dados-negocio"], niveis: ["junior", "pleno"], local: "brasil"|"global", modalidade: "remoto"|"qualquer", palavrasChave: ["sql"] }
// (adaptacao BR) "nivel" (texto unico) continua aceito por compatibilidade.
export function niveisDaConfig(config) {
  const lista = Array.isArray(config.niveis) && config.niveis.length ? config.niveis : String(config.nivel ?? "pleno").split(/[,\s]+/);
  const validos = lista.map((n) => n.trim()).filter((n) => COMUM.niveis[n]);
  return validos.length ? validos : ["pleno"];
}
export function criarPontuador(config) {
  const areas = (config.areas?.length ? config.areas : Object.keys(AREAS.areas))
    .filter((a) => AREAS.areas[a])
    .map((a) => ({
      chave: a,
      excluir: re(AREAS.areas[a].excluir),
      alvos: AREAS.areas[a].titulosAlvo.map((t) => ({ ...t, re: re(t.re) })),
    }));
  const aceitos = niveisDaConfig(config);
  const soRemoto = config.modalidade === "remoto";
  const global = config.local === "global";
  const chaves = (config.palavrasChave ?? []).map((k) => semAcento(k).toLowerCase().trim()).filter(Boolean)
    .map((k) => new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i"));

  return function pontuar(vaga) {
    const titulo = semAcento(vaga.titulo).toLowerCase();
    const local = semAcento(vaga.local).toLowerCase();
    const desc = semAcento(vaga.descricao).toLowerCase();
    const razoes = [];
    const flags = [];

    if (COMUM.seniExcluir.test(titulo)) return { score: 0, faixa: "baixa", descartada: true, motivo: "estagio ou trainee", razoes, flags };

    // Nivel lido do titulo. Informou e nao e um dos escolhidos: sai. Nao informou: fica.
    const niveisNoTitulo = Object.keys(COMUM.niveis).filter((n) => COMUM.niveis[n].test(titulo));
    const nivelOk = niveisNoTitulo.some((n) => aceitos.includes(n));
    if (niveisNoTitulo.length && !nivelOk) {
      return { score: 0, faixa: "baixa", descartada: true, motivo: `nivel fora do que voce procura (${niveisNoTitulo.join("/")})`, razoes, flags };
    }

    // Modalidade: com "so remoto", vaga hibrida ou presencial declarada sai.
    const textoLocal = `${local} ${titulo}`;
    const temRemoto = COMUM.remoto.test(textoLocal) || vaga.remoto === true;
    const naoRemota = !temRemoto && (COMUM.naoRemoto.test(textoLocal) || vaga.remoto === false);
    if (soRemoto && naoRemota) return { score: 0, faixa: "baixa", descartada: true, motivo: "hibrida ou presencial", razoes, flags };

    let melhor = null;
    for (const a of areas) {
      if (a.excluir.test(titulo)) continue;
      for (const t of a.alvos) if (t.re.test(titulo) && (!melhor || t.pts > melhor.pts)) melhor = t;
    }
    if (!melhor) return { score: 0, faixa: "baixa", descartada: true, motivo: "titulo fora das suas areas", razoes, flags };

    let score = melhor.pts;
    razoes.push(`titulo: ${melhor.tema} (+${melhor.pts})`);

    if (nivelOk) {
      score += 10;
      razoes.push(`nivel compativel: ${niveisNoTitulo.filter((n) => aceitos.includes(n)).join("/")} (+10)`);
    } else {
      flags.push("nivel nao informado no titulo: confira na descricao");
    }
    if (!aceitos.includes("lead") && COMUM.lider.test(titulo)) flags.push("lideranca: confira se pede gestao de pessoas");
    if (soRemoto && !temRemoto) {
      score -= 10;
      razoes.push("modalidade nao informada (-10)");
      flags.push("modalidade nao informada: confira se e remota");
    }

    const remoto = /remote|remoto/.test(local) || /remote|remoto/.test(titulo) || (vaga.remoto === true && !local);
    if (COMUM.br.test(local)) {
      score += 25;
      razoes.push("local: Brasil (+25)");
    } else if (COMUM.amplo.test(local)) {
      const pts = global ? 25 : 14;
      score += pts;
      razoes.push(`local: LATAM ou global (+${pts})`);
    } else if (remoto && !COMUM.restrito.test(local)) {
      const pts = global ? 14 : 4;
      score += pts;
      razoes.push(`remoto sem pais declarado (+${pts})`);
      flags.push("remoto: confirmar se aceita candidato do Brasil");
    } else if (remoto) {
      score -= global ? 15 : 30;
      razoes.push(`remoto restrito a outro pais (-${global ? 15 : 30})`);
      flags.push("remoto restrito a outro pais");
    } else {
      score -= 40;
      razoes.push("presencial fora do Brasil (-40)");
      flags.push("presencial fora do Brasil");
    }

    if (COMUM.eua.test(desc) && !COMUM.br.test(local)) {
      score -= 25;
      razoes.push("exige autorizacao de trabalho no pais (-25)");
      flags.push("exige autorizacao de trabalho ou nao patrocina visto");
    }

    const achadas = chaves.filter((r) => r.test(desc) || r.test(titulo)).length;
    const kw = Math.min(12, achadas * 2);
    if (kw) razoes.push(`${achadas} termos do seu perfil na vaga (+${kw})`);
    score += kw;

    const dias = diasDesde(vaga.publicadoEm);
    if (COMUM.talentos.test(desc.slice(0, 1500)) || COMUM.talentos.test(titulo)) {
      score -= 15;
      flags.push("banco de talentos ou cadastro reserva");
    }
    if (dias !== null && dias > C.diasParada) {
      score -= 25;
      flags.push(`publicada ha ${dias} dias, provavelmente parada`);
    } else if (dias !== null && dias > C.diasMuitoAntiga) {
      score -= 15;
      flags.push(`publicada ha ${dias} dias`);
    } else if (dias !== null && dias > C.diasAntiga) {
      score -= 8;
      flags.push(`publicada ha ${dias} dias`);
    }

    score = Math.max(0, Math.min(100, score));
    return { score, faixa: faixaDe(score), descartada: false, razoes, flags };
  };
}
