// ===== GESTÃO: USUÁRIOS E LOJAS DA REDE =====
// Usa db, lojaId, lojas, papel, esc, toast, $ e selecionarLoja de app.js.
// As permissões são conferidas no banco (funções do Supabase) e na função
// "cadastrar-usuario"; aqui só escondemos o que o usuário não pode usar.

// Mensagem de erro amigável vinda do banco ou da função
async function mensagemDeErro(error, padrao) {
  try {
    const corpo = await error?.context?.json?.();
    if (corpo?.erro) return corpo.erro;
  } catch (_) { /* resposta sem JSON */ }
  return error?.message || padrao;
}

// ----- Usuários -----
async function carregarUsuarios() {
  $("usu-lista").innerHTML = '<tr><td colspan="3">Carregando...</td></tr>';
  const { data, error } = await db.rpc("usuarios_da_loja", { p_loja: lojaId });
  if (error) {
    $("usu-lista").innerHTML = "";
    return toast(await mensagemDeErro(error, "Erro ao carregar usuários."), true);
  }

  const { data: { user } } = await db.auth.getUser();
  $("usu-lista").innerHTML = data.map((u) => `
    <tr>
      <td>${esc(u.email)}${u.user_id === user?.id ? " <small>(você)</small>" : ""}</td>
      <td><span class="tag ${u.papel === "gerente" ? "gerente" : "atendente"}">${u.papel === "gerente" ? "Gerente" : "Atendente"}</span></td>
      <td>${u.user_id === user?.id ? "" :
        `<button class="btn pequeno" data-remover="${esc(u.user_id)}" data-email="${esc(u.email)}">Remover</button>`}</td>
    </tr>`).join("");
}

$("btn-usuarios").addEventListener("click", () => {
  $("usu-loja").textContent = lojas.find((l) => l.id === lojaId)?.nome ?? "";
  $("form-usuario").reset();
  $("modal-usuarios").showModal();
  carregarUsuarios();
});

$("usu-fechar").addEventListener("click", () => $("modal-usuarios").close());

$("usu-lista").addEventListener("click", async (e) => {
  const id = e.target.dataset.remover;
  if (!id) return;
  if (!confirm(`Remover o acesso de ${e.target.dataset.email} a esta loja? A conta não é apagada.`)) return;

  const { error } = await db.rpc("remover_usuario_loja", { p_loja: lojaId, p_user: id });
  if (error) return toast(await mensagemDeErro(error, "Erro ao remover."), true);
  toast("Acesso removido.");
  carregarUsuarios();
});

$("form-usuario").addEventListener("submit", async (e) => {
  e.preventDefault();
  const botao = $("usu-salvar");
  botao.disabled = true;
  botao.textContent = "Cadastrando...";

  const { data, error } = await db.functions.invoke("cadastrar-usuario", {
    body: {
      loja_id: lojaId,
      email: $("usu-email").value.trim(),
      senha: $("usu-senha").value,
      papel: $("usu-papel").value,
    },
  });

  botao.disabled = false;
  botao.textContent = "Cadastrar";
  if (error || data?.erro) {
    return toast(data?.erro ?? await mensagemDeErro(error, "Erro ao cadastrar."), true);
  }

  toast(data.criado
    ? "Usuário criado! Passe o e-mail e a senha temporária para a pessoa."
    : "Esse e-mail já tinha conta: o acesso a esta loja foi liberado.");
  $("form-usuario").reset();
  carregarUsuarios();
});

// ----- Nova loja da rede -----
function abrirNovaLoja() {
  $("form-loja").reset();
  $("modal-loja").showModal();
}

$("loja-cancelar").addEventListener("click", () => $("modal-loja").close());

$("form-loja").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nome = $("loja-nome").value.trim();
  const emailGerente = $("loja-gerente-email").value.trim();
  const senhaGerente = $("loja-gerente-senha").value;
  const { data: novaId, error } = await db.rpc("criar_loja", { p_nome: nome });
  if (error) return toast(await mensagemDeErro(error, "Erro ao criar a loja."), true);

  // Gerente da loja (opcional): conta nova ou acesso para quem já tem conta
  let aviso = `Loja "${nome}" criada. Você já está nela.`;
  if (emailGerente) {
    const { data, error: erroGerente } = await db.functions.invoke("cadastrar-usuario", {
      body: { loja_id: novaId, email: emailGerente, senha: senhaGerente, papel: "gerente" },
    });
    if (erroGerente || data?.erro) {
      aviso = `Loja "${nome}" criada, mas o gerente não foi cadastrado: ` +
        (data?.erro ?? await mensagemDeErro(erroGerente, "erro ao cadastrar.")) +
        " Cadastre pela tela de Usuários da loja.";
    } else {
      aviso = data.criado
        ? `Loja "${nome}" criada e ${emailGerente} cadastrado como gerente. Passe a senha temporária para ele.`
        : `Loja "${nome}" criada e ${emailGerente} (que já tinha conta) virou gerente dela.`;
    }
  }

  const { data: lista } = await db.rpc("minhas_lojas_detalhes");
  if (lista?.length) lojas = lista;
  $("modal-loja").close();
  toast(aviso, aviso.includes("não foi cadastrado"));
  selecionarLoja(novaId);
});
