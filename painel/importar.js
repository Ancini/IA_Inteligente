// ===== IMPORTAÇÃO DE PRODUTOS POR CSV =====
// Aceita o CSV baixado da planilha de produtos (separador , ou ;, vírgula decimal,
// "R$", acentos e BOM). Usa as variáveis e funções de app.js (db, lojaId, produtos,
// esc, toast, carregarProdutos, moeda, numero, $).

const COLUNAS = {
  nome: ["nome do produto", "nome", "produto"],
  preco: ["preco (r$)", "preco", "valor", "preco unitario"],
  unidade: ["unidade", "unid", "un"],
  estoque: ["estoque", "quantidade", "qtd"],
  ativo: ["ativo", "status", "situacao"],
  descricao: ["descricao (opcional)", "descricao", "observacao"],
};

let linhasImportacao = [];

const semAcento = (t) =>
  String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// Separa o CSV em linhas/colunas respeitando aspas ("Areia, média" fica numa coluna só)
function lerCSV(texto) {
  texto = texto.replace(/^﻿/, "");
  const primeira = texto.split(/\r?\n/, 1)[0];
  const sep = (primeira.match(/;/g) || []).length > (primeira.match(/,/g) || []).length ? ";" : ",";

  const linhas = [];
  let linha = [], campo = "", aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = "";
    } else campo += c;
  }
  if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas.filter((l) => l.some((v) => v.trim() !== ""));
}

// "R$ 1.234,50" -> 1234.5 | "38,90" -> 38.9 | "150.00" -> 150 | "5.000" -> 5000
function lerNumero(valor) {
  let t = String(valor ?? "").replace(/R\$|\s/g, "");
  if (t === "") return null;
  if (t.includes(",") && t.includes(".")) t = t.replace(/\./g, "").replace(",", ".");
  else if (t.includes(",")) t = t.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

function lerAtivo(valor) {
  const t = semAcento(valor);
  if (t === "") return true;
  if (["sim", "s", "true", "verdadeiro", "1", "ativo", "x"].includes(t)) return true;
  if (["nao", "n", "false", "falso", "0", "inativo"].includes(t)) return false;
  return null;
}

function prepararImportacao(texto) {
  const linhas = lerCSV(texto);
  if (linhas.length < 2) throw new Error("O arquivo não tem produtos.");

  const cabecalho = linhas[0].map(semAcento);
  const indice = {};
  for (const [campo, nomes] of Object.entries(COLUNAS)) {
    indice[campo] = cabecalho.findIndex((h) => nomes.includes(h));
  }
  if (indice.nome < 0 || indice.preco < 0) {
    throw new Error('O arquivo precisa das colunas "Nome do produto" e "Preço (R$)".');
  }

  const existentes = new Map(produtos.map((p) => [semAcento(p.nome), p]));
  const vistos = new Set();

  return linhas.slice(1).map((cols, i) => {
    const pegar = (campo) => (indice[campo] >= 0 ? (cols[indice[campo]] ?? "").trim() : "");
    const nome = pegar("nome").replace(/\s+/g, " ");
    const preco = lerNumero(pegar("preco"));
    const estoque = lerNumero(pegar("estoque"));
    const ativo = lerAtivo(pegar("ativo"));
    const chave = semAcento(nome);

    const erros = [];
    if (!nome) erros.push("sem nome");
    else if (nome.length > 120) erros.push("nome muito longo");
    if (preco === null || Number.isNaN(preco) || preco < 0) erros.push("preço inválido");
    if (Number.isNaN(estoque) || (estoque !== null && estoque < 0)) erros.push("estoque inválido");
    if (ativo === null) erros.push('ativo deve ser "Sim" ou "Não"');
    if (chave && vistos.has(chave)) erros.push("nome repetido no arquivo");
    vistos.add(chave);

    const existente = existentes.get(chave);
    return {
      linha: i + 2,
      nome,
      descricao: pegar("descricao").slice(0, 200) || null,
      unidade: pegar("unidade") || existente?.unidade || "un",
      preco,
      estoque: estoque ?? existente?.quantidade ?? 0,
      ativo,
      idExistente: existente?.id ?? null,
      erro: erros.join(", "),
    };
  });
}

function mostrarPrevia() {
  const validas = linhasImportacao.filter((l) => !l.erro);
  const novos = validas.filter((l) => !l.idExistente).length;
  const atualizados = validas.length - novos;
  const comErro = linhasImportacao.length - validas.length;

  $("imp-resumo").textContent =
    `${novos} novo(s), ${atualizados} para atualizar` +
    (comErro ? `, ${comErro} com erro (serão ignorados).` : ".");

  $("imp-linhas").innerHTML = linhasImportacao.map((l) => `
    <tr class="${l.erro ? "imp-erro" : ""}">
      <td>${l.linha}</td>
      <td>${esc(l.nome) || "<em>(vazio)</em>"}</td>
      <td class="num">${Number.isFinite(l.preco) ? moeda.format(l.preco) : "—"}</td>
      <td>${esc(l.unidade)}</td>
      <td class="num">${Number.isFinite(l.estoque) ? numero.format(l.estoque) : "—"}</td>
      <td>${l.ativo === null ? "—" : l.ativo ? "Sim" : "Não"}</td>
      <td>${l.erro
        ? `<span class="acao-erro">${esc(l.erro)}</span>`
        : l.idExistente ? '<span class="acao-atualizar">Atualizar</span>' : '<span class="acao-novo">Novo</span>'}</td>
    </tr>`).join("");

  $("imp-confirmar").disabled = validas.length === 0;
  $("modal-importar").showModal();
}

async function executarImportacao() {
  const validas = linhasImportacao.filter((l) => !l.erro);
  const botao = $("imp-confirmar");
  botao.disabled = true;
  botao.textContent = "Importando...";

  try {
    const dados = (l) => ({
      nome: l.nome, descricao: l.descricao, unidade: l.unidade, preco: l.preco, ativo: l.ativo,
    });
    const estoque = [];

    // 1) Novos produtos (de uma vez)
    const novos = validas.filter((l) => !l.idExistente);
    if (novos.length) {
      const { data, error } = await db
        .from("produtos")
        .insert(novos.map((l) => ({ ...dados(l), loja_id: lojaId })))
        .select("id, nome");
      if (error) throw error;
      const idPorNome = new Map(data.map((p) => [semAcento(p.nome), p.id]));
      novos.forEach((l) => estoque.push({ produto_id: idPorNome.get(semAcento(l.nome)), loja_id: lojaId, quantidade: l.estoque }));
    }

    // 2) Produtos existentes (atualiza em lotes de 10)
    const atualizar = validas.filter((l) => l.idExistente);
    for (let i = 0; i < atualizar.length; i += 10) {
      const lote = atualizar.slice(i, i + 10);
      const respostas = await Promise.all(
        lote.map((l) => db.from("produtos").update(dados(l)).eq("id", l.idExistente))
      );
      const falha = respostas.find((r) => r.error);
      if (falha) throw falha.error;
      lote.forEach((l) => estoque.push({ produto_id: l.idExistente, loja_id: lojaId, quantidade: l.estoque }));
    }

    // 3) Estoque de todos (de uma vez)
    if (estoque.length) {
      const { error } = await db.from("estoque").upsert(estoque, { onConflict: "produto_id" });
      if (error) throw error;
    }

    $("modal-importar").close();
    toast(`${validas.length} produto(s) importado(s)! O robô já usa os dados novos.`);
  } catch (e) {
    console.error(e);
    toast("Erro na importação. Nenhum dado foi perdido; confira e tente de novo.", true);
  } finally {
    botao.textContent = "Importar";
    botao.disabled = false;
    carregarProdutos();
  }
}

function baixarModelo() {
  const csv = [
    "Nome do produto;Preço (R$);Unidade;Estoque;Ativo;Descrição (opcional)",
    "Perfume Floral 100 ml;89,90;frasco;15;Sim;Exemplo: apague ou substitua",
    "Kit presente;129,90;kit;8;Sim;",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "modelo-produtos.csv" });
  a.click();
  URL.revokeObjectURL(url);
}

// ===== EVENTOS =====
$("btn-importar").addEventListener("click", () => $("arquivo-csv").click());

$("arquivo-csv").addEventListener("change", async (e) => {
  const arquivo = e.target.files[0];
  e.target.value = ""; // permite escolher o mesmo arquivo de novo
  if (!arquivo) return;
  if (arquivo.size > 2 * 1024 * 1024) return toast("Arquivo muito grande (máx. 2 MB).", true);

  try {
    linhasImportacao = prepararImportacao(await arquivo.text());
    mostrarPrevia();
  } catch (erro) {
    toast(erro.message, true);
  }
});

$("imp-cancelar").addEventListener("click", () => $("modal-importar").close());
$("imp-confirmar").addEventListener("click", executarImportacao);
$("imp-modelo").addEventListener("click", baixarModelo);
