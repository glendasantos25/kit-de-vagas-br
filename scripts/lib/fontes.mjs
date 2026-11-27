import { createHash } from "node:crypto";
import { getJson, getText, sleep } from "./http.mjs";
import { htmlParaTexto, limitar, decodificar } from "./texto.mjs";

// Algumas paginas de carreira da Gupy usam como nome um slogan ("VENHA SER #SANGUELARANJA 🧡🚀"). Nesses casos o nome que
// a pessoa ve vem do endereco (fcamara.gupy.io). O id continua usando o nome bruto: mudar o id faria vagas ja
// marcadas como enviadas voltarem a aparecer.
export function nomeLimpo(bruto, url) {
  const estranho = /[#!🧡🚀✨💜💙]|^(venha|vem|seja|trabalhe|junte)\b/i.test(bruto) || bruto.length > 40;
  if (!estranho) return bruto;
  try {
    const sub = new URL(url).hostname.split(".")[0];
    if (sub && !["portal", "www", "gupy"].includes(sub)) return sub.charAt(0).toUpperCase() + sub.slice(1);
  } catch {
    // sem endereco valido: fica o nome bruto
  }
  return bruto;
}

export function montarVaga({ fonte, empresa, idOriginal, titulo, local, remoto, url, descricao, publicadoEm, equipe }) {
  const bruto = decodificar(String(empresa ?? "?")).trim();
  const id = `${fonte}:${bruto}:${idOriginal}`;
  return {
    id,
    curto: createHash("sha1").update(id).digest("hex").slice(0, 7),
    fonte,
    empresa: nomeLimpo(bruto, url),
    titulo: decodificar(String(titulo ?? "")).trim(),
    local: decodificar(String(local ?? "")).trim(),
    remoto: remoto ?? null,
    url,
    equipe: equipe ?? "",
    publicadoEm: publicadoEm ? new Date(publicadoEm).toISOString().slice(0, 10) : null,
    descricao: limitar(htmlParaTexto(descricao), 8000),
  };
}

// ---------- ATS com pagina publica por empresa ----------
const lerGreenhouse = async (slug, nome) => {
  const d = await getJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`);
  return (d.jobs ?? []).map((j) =>
    montarVaga({
      fonte: "greenhouse", empresa: nome, idOriginal: j.id, titulo: j.title,
      local: j.location?.name, url: j.absolute_url, descricao: j.content,
      publicadoEm: j.first_published ?? j.updated_at,
      equipe: (j.departments ?? []).map((x) => x.name).join(", "),
    }),
  );
};

const lerLever = async (slug, nome) => {
  let lista;
  try {
    lista = await getJson(`https://api.lever.co/v0/postings/${slug}?mode=json`);
  } catch (e) {
    if (e.status !== 404) throw e;
    lista = await getJson(`https://api.eu.lever.co/v0/postings/${slug}?mode=json`);
  }
  return lista.map((j) =>
    montarVaga({
      fonte: "lever", empresa: nome, idOriginal: j.id, titulo: j.text,
      local: j.categories?.location ?? (j.categories?.allLocations ?? []).join(", "),
      remoto: j.workplaceType ? j.workplaceType === "remote" : null,
      url: j.hostedUrl, descricao: j.descriptionPlain ?? j.description,
      publicadoEm: j.createdAt, equipe: j.categories?.team,
    }),
  );
};

const lerAshby = async (slug, nome) => {
  const d = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`);
  return (d.jobs ?? [])
    .filter((j) => j.isListed !== false)
    .map((j) =>
      montarVaga({
        fonte: "ashby", empresa: nome, idOriginal: j.id, titulo: j.title,
        local: [j.location, ...(j.secondaryLocations ?? []).map((x) => x.location)].filter(Boolean).join("; "),
        remoto: j.isRemote ?? null, url: j.jobUrl,
        descricao: j.descriptionPlain ?? j.descriptionHtml,
        publicadoEm: j.publishedAt, equipe: j.team ?? j.department,
      }),
    );
};

const lerWorkable = async (slug, nome) => {
  const d = await getJson(`https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`);
  return (d.jobs ?? []).map((j) =>
    montarVaga({
      fonte: "workable", empresa: nome, idOriginal: j.shortcode, titulo: j.title,
      local: [j.city, j.state, j.country].filter(Boolean).join(", "),
      remoto: j.telecommuting ?? null, url: j.url,
      descricao: j.description, publicadoEm: j.published_on, equipe: j.department,
    }),
  );
};

// ---------- InHire ----------
// Rota publica que a propria pagina NOME.inhire.app/vagas usa (sem login). A empresa vai no cabecalho X-Tenant.
// A lista nao traz descricao nem data: o kit pede o detalhe de cada vaga, uma por vez, com pausa.
const INHIRE = "https://api.inhire.app/job-posts/public/pages";
const INHIRE_MODALIDADE = { remote: "Remoto", hybrid: "Hibrido", "on-site": "Presencial", onsite: "Presencial" };
const INHIRE_MAX_VAGAS = 60;

// "Barueri, SP, BR" -> "Barueri, SP, Brasil"; "BR" -> "Brasil". Outros paises ficam como vieram.
function localInhire(local) {
  const partes = String(local ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (partes.length && partes[partes.length - 1].toUpperCase() === "BR") partes[partes.length - 1] = "Brasil";
  return partes;
}

export function vagaInhire(slug, nome, j, detalhe = {}) {
  const tipo = String(detalhe.workplaceType ?? j.workplaceType ?? "").toLowerCase();
  const rotulo = INHIRE_MODALIDADE[tipo];
  return montarVaga({
    fonte: "inhire", empresa: nome, idOriginal: j.jobId, titulo: detalhe.displayName ?? j.displayName,
    local: [...localInhire(detalhe.location ?? j.location), rotulo].filter(Boolean).join(", "),
    remoto: rotulo ? tipo === "remote" : null,
    url: `https://${slug}.inhire.app/vagas/${j.jobId}`,
    descricao: [detalhe.description, detalhe.locationComplement].filter(Boolean).join("\n"),
    publicadoEm: detalhe.lastPublishedAt ?? detalhe.publishedAt ?? null,
  });
}

export const lerInhire = async (slug, nome) => {
  const cab = { headers: { "X-Tenant": slug } };
  const d = await getJson(INHIRE, cab);
  const lista = (d.jobsPage ?? []).filter((j) => j.jobId && (j.status ?? "published") === "published").slice(0, INHIRE_MAX_VAGAS);
  const vagas = [];
  for (const j of lista) {
    let detalhe = {};
    try {
      detalhe = await getJson(`${INHIRE}/${encodeURIComponent(j.jobId)}`, cab);
    } catch {
      // sem o detalhe a vaga ainda entra, so sem descricao e data
    }
    vagas.push(vagaInhire(slug, nome, j, detalhe));
    await sleep(300);
  }
  return vagas;
};

// ---------- Solides ----------
// Rotas publicas que as paginas NOME.vagas.solides.com.br e o portal vagas.solides.com.br usam (sem login).
// No maximo 25 vagas por pagina (a rota recusa mais).
const SOLIDES = "https://apigw.solides.com.br/jobs/v3";
const SOLIDES_MODALIDADE = { remoto: "Remoto", hibrido: "Hibrido", presencial: "Presencial" };
const SOLIDES_POR_PAGINA = 25;

// O nome da empresa vem da propria Solides, nao da lista do kit: assim a mesma vaga, achada pela pagina da empresa
// e pela busca do portal, tem o mesmo id e aparece uma vez so.
export function vagaSolides(j, nome) {
  const tipo = String(j.jobType ?? "").toLowerCase();
  const rotulo = SOLIDES_MODALIDADE[tipo] ?? (j.homeOffice ? "Remoto" : undefined);
  return montarVaga({
    fonte: "solides", empresa: String(j.companyName ?? "").trim() || nome || j.slug || "?", idOriginal: j.id, titulo: j.title,
    local: [j.city?.name, j.state?.code, "Brasil", rotulo].filter(Boolean).join(", "),
    remoto: rotulo ? rotulo === "Remoto" : null,
    url: `https://${j.slug}.vagas.solides.com.br/vaga/${j.id}`,
    descricao: j.description, publicadoEm: j.createdAt,
    equipe: (j.occupationAreas ?? []).map((x) => x.name).join(", "),
  });
}

// Fora: vaga escondida ou desligada, que nao recebe curriculo, ou de pagina de empresa desativada ("desativado0100101").
const vagaSolidesValida = (j) =>
  j && j.id && j.slug && !j.isHiddenJob && !j.isDisabled && j.receivingResume !== false && !/^desativad/i.test(j.slug);

export const lerSolides = async (slug, nome, paginasMax = 8) => {
  const vagas = [];
  for (let pagina = 1; pagina <= paginasMax; pagina++) {
    const d = await getJson(`${SOLIDES}/companies/${encodeURIComponent(slug)}/vacancies?take=${SOLIDES_POR_PAGINA}&page=${pagina}`);
    for (const j of d.data ?? []) if (vagaSolidesValida(j)) vagas.push(vagaSolides(j, nome));
    if (pagina >= (d.totalPages ?? 0)) break;
    await sleep(400);
  }
  return vagas;
};

// Busca do portal: traz vagas com QUALQUER palavra do termo, em ordem de data, entao vem muita coisa fora da area.
// O pontuador do kit descarta o resto. Com soRemoto, a propria busca ja pede so vagas remotas.
export async function buscarSolides(buscas, { soRemoto = true, paginasMax = 4, pausa = 600 } = {}) {
  const vistas = new Map();
  for (const busca of buscas) {
    for (let pagina = 1; pagina <= paginasMax; pagina++) {
      const q = new URLSearchParams({ page: String(pagina), take: String(SOLIDES_POR_PAGINA), title: busca });
      if (soRemoto) q.set("jobsType", "remoto");
      const d = await getJson(`${SOLIDES}/vacancies?${q}`);
      for (const j of d.data ?? []) if (vagaSolidesValida(j)) vistas.set(j.id, j);
      await sleep(pausa);
      if (pagina >= (d.totalPages ?? 0)) break;
    }
  }
  return [...vistas.values()].map((j) => vagaSolides(j, j.companyName));
}

export const LEITORES = { greenhouse: lerGreenhouse, lever: lerLever, ashby: lerAshby, workable: lerWorkable, inhire: lerInhire, solides: lerSolides };

// Descobre o sistema de vagas a partir do link da pagina de carreiras da empresa.
export function detectarAts(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const partes = u.pathname.split("/").filter(Boolean);
  const h = u.hostname.toLowerCase();
  if (/(^|\.)greenhouse\.io$/.test(h) && partes[0]) return { ats: "greenhouse", slug: partes[0] };
  if (/(^|\.)lever\.co$/.test(h) && partes[0]) return { ats: "lever", slug: partes[0] };
  if (/(^|\.)ashbyhq\.com$/.test(h) && partes[0]) return { ats: "ashby", slug: partes[0] };
  if (/(^|\.)workable\.com$/.test(h) && partes[0]) return { ats: "workable", slug: partes[0] };
  // InHire e Solides: a empresa esta no subdominio (acme.inhire.app/vagas, acme.vagas.solides.com.br)
  let m = h.match(/^([a-z0-9-]+)\.inhire\.app$/);
  if (m && !["www", "api", "files", "app"].includes(m[1])) return { ats: "inhire", slug: m[1] };
  m = h.match(/^([a-z0-9-]+)\.vagas\.solides\.com\.br$/);
  if (m && !["www", "auth", "perfil"].includes(m[1])) return { ats: "solides", slug: m[1] };
  return null;
}

export async function sondar(ats, slug) {
  try {
    const vagas = await LEITORES[ats](slug, slug);
    return { ok: true, total: vagas.length };
  } catch (e) {
    return { ok: false, erro: e.message };
  }
}

// ---------- feeds de vagas remotas ----------
function tag(bloco, nome) {
  const m = bloco.match(new RegExp(`<${nome}[^>]*>([\\s\\S]*?)</${nome}>`, "i"));
  return m ? m[1].replace(/^<!\[CDATA\[|\]\]>$/g, "").trim() : "";
}

export const lerRemotive = async (categoria) => {
  const d = await getJson(`https://remotive.com/api/remote-jobs?category=${encodeURIComponent(categoria)}&limit=200`);
  return (d.jobs ?? []).map((j) =>
    montarVaga({
      fonte: "remotive", empresa: j.company_name, idOriginal: j.id, titulo: j.title,
      local: j.candidate_required_location, remoto: true, url: j.url,
      descricao: j.description, publicadoEm: j.publication_date, equipe: j.category,
    }),
  );
};

export const lerRemoteOk = async () => {
  const d = await getJson("https://remoteok.com/api");
  return d
    .filter((j) => j && j.id && j.position)
    .map((j) =>
      montarVaga({
        fonte: "remoteok", empresa: j.company, idOriginal: j.id, titulo: j.position,
        local: j.location || "Remote", remoto: true, url: j.url,
        descricao: j.description, publicadoEm: j.date, equipe: (j.tags ?? []).join(", "),
      }),
    );
};

export const lerWeWorkRemotely = async (categoria) => {
  const xml = await getText(`https://weworkremotely.com/categories/${categoria}.rss`);
  return xml.split(/<item>/i).slice(1).map((it) => {
    const titulo = tag(it, "title");
    const [empresa, ...resto] = titulo.split(":");
    return montarVaga({
      fonte: "weworkremotely", empresa: resto.length ? empresa.trim() : "?",
      idOriginal: tag(it, "guid") || tag(it, "link"),
      titulo: resto.length ? resto.join(":").trim() : titulo,
      local: tag(it, "region") || "Remote", remoto: true, url: tag(it, "link"),
      descricao: tag(it, "description"), publicadoEm: tag(it, "pubDate") || null,
    });
  });
};

// ---------- Gupy ----------
// Rota publica SEM documentacao oficial: ja mudou antes e pode mudar de novo.
// Os termos de uso do candidato da Gupy restringem copia automatizada. O kit liga esta fonte por
// padrao e avisa a pessoa, que pode desligar com: kit.mjs config-set gupy nao
const GUPY = "https://portal.gupy.io/api/job-search/jobs";
const ROTULO_LOCAL = { remote: "Remoto", hybrid: "Hibrido", "on-site": "Presencial" };

export async function lerGupy(buscas, paginasMax = 4) {
  const vistas = new Map();
  for (const busca of buscas) {
    let offset = 0;
    for (let pagina = 0; pagina < paginasMax; pagina++) {
      const d = await getJson(`${GUPY}?jobName=${encodeURIComponent(busca)}&limit=50&offset=${offset}`);
      for (const j of d.data ?? []) vistas.set(j.id, j);
      offset += 50;
      if (offset >= (d.pagination?.total ?? 0)) break;
      await sleep(250);
    }
    await sleep(250);
  }
  return [...vistas.values()].map((j) =>
    montarVaga({
      fonte: "gupy", empresa: j.careerPageName || "?", idOriginal: j.id, titulo: j.name,
      local: [j.city, j.state, "Brasil", ROTULO_LOCAL[j.workplaceType]].filter(Boolean).join(", "),
      remoto: j.workplaceType === "remote", url: j.jobUrl,
      descricao: j.description, publicadoEm: j.publishedDate,
    }),
  );
}
