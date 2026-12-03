# Manual de uso — Painel Administrativo do Conexões Polo 1

Guia para a coordenação e para os administradores do painel.
Endereço: `https://conexoes-polo1.vercel.app/admin/`

---

## 1. Entrar no painel

1. Abra `/admin/` no navegador.
2. Informe o **e-mail** e a **senha** que a coordenação cadastrou.
3. Clique em **Entrar**.

- O painel abre na tela **Painel**, com os indicadores do catálogo.
- Para sair, clique em **Sair**, no canto superior direito.
- Se a sessão for encerrada em outra aba, o painel volta sozinho para a tela
  de login — nada fica exposto.

> Não existe cadastro público de administradores. Só a coordenação cria acessos.

---

## 2. O que cada papel pode fazer

| | Administrador | Operador | Usuário |
|---|---|---|---|
| Ver o painel e as listas | sim | sim | sim |
| Criar e editar cursos, horários, categorias e professores | sim | sim | não |
| Arquivar e reativar registros | sim | sim | não |
| **Excluir** definitivamente um registro | sim | **não** | não |
| Ver o histórico de alterações | sim | sim | não |
| Cadastrar e gerenciar acessos | sim | **não** | não |

As permissões são aplicadas **no servidor** (banco de dados e Edge Functions),
não apenas na interface. Se alguém tentar contornar a tela, a operação é
recusada.

---

## 3. A confirmação de senha

Toda alteração ou exclusão abre uma janela pedindo para **digitar a senha
do administrador de novo**.

```
┌──────────────────────────────────────────┐
│ Confirmar operação                       │
│                                          │
│ Atualizar o curso Alongamento Danjeon    │
│                                          │
│ Sua senha *obrigatório*                  │
│ [••••••••••••]                           │
│                                          │
│ A senha é conferida no servidor e não    │
│ fica guardada em lugar nenhum.           │
│                                          │
│            [Cancelar]  [Salvar alterações]│
└──────────────────────────────────────────┘
```

- A senha **não** fica gravada no navegador, em cookies ou no histórico.
- `Esc` ou **Cancelar** desistem da operação.
- Se a senha estiver errada, a janela continua aberta com a mensagem de erro.
- A validação acontece no servidor: a senha precisa ser a do administrador
  **autenticado** (não a de outra conta).

---

## 4. Cursos

Tela: **Cursos** (`/admin/cursos.html`).

| Ação | Como fazer |
|------|-----------|
| Ver | Lista com busca, filtro por categoria e por situação (ativos, arquivados, todos). |
| Criar | **Novo curso** → nome, categoria, descrição e situação. |
| Editar | Botão de edição na linha do curso. |
| Arquivar | **Arquivar** — o curso sai do site, mas continua no banco. |
| Reativar | **Reativar** — o curso volta ao site. |
| Excluir | **Excluir** (só administrador) — definitivo. |

**Sobre o identificador (slug).** Cada curso tem um endereço próprio
(`/cursos/alongamento-danjeon`). O identificador é gerado pelo servidor quando
o curso é criado e **não muda** quando o nome é alterado — os links já
divulgados continuam funcionando. Ele aparece em modo somente leitura, com um
botão para copiar.

**Descrição.** O texto cadastrado aqui aparece na página pública do curso. Se
o campo ficar vazio, o site usa o texto editorial já existente — nada é
inventado.

> **Importante:** ao arquivar um curso, os horários dele também são
> arquivados. Ao reativar o curso, os horários **não** voltam sozinhos: é
> preciso reativar cada um, para não ressuscitar turmas que a coordenação
> tinha encerrado.

---

## 5. Horários

Tela: **Horários** (`/admin/horarios.html`).

Cada horário pertence a um curso e informa:

- **dia da semana** (domingo a sábado);
- **hora de início e de término** (a hora final precisa ser depois da inicial);
- **professor** (opcional);
- **status das vagas** (o padrão é “Vagas disponíveis”);
- **observação** (opcional, aparece na página do curso);
- **situação** (ativo ou arquivado).

Filtros por curso e por dia da semana ajudam a achar o registro certo.

O **período** do dia (manhã, tarde ou noite) é calculado pelo site a partir da
hora de início — não precisa ser preenchido.

---

## 6. Categorias e professores

Telas: **Categorias** (`/admin/categorias.html`) e **Professores**
(`/admin/professores.html`).

Listas simples, com busca e campos de criação/edição rápidos.

Regras que o servidor aplica:

- uma categoria **em uso** por cursos ativos não pode ser arquivada;
- um professor **ligado a horários ativos** não pode ser arquivado;
- antes de excluir, o painel **arquiva** — a exclusão definitiva é sempre uma
  etapa seguinte, consciente.

---

## 7. Histórico de alterações

Tela: **Histórico** (`/admin/historico.html`) — disponível para Administrador e Operador.

Cada operação bem-sucedida fica registrada com:

- data e hora;
- quem fez (e-mail e papel);
- a ação (criar, atualizar, arquivar, reativar, excluir);
- a tabela e o registro afetado;
- um resumo em português;
- **os valores antes e depois** — expostos ao clicar na linha.

Operações que **falharam** não entram no histórico.

> O histórico registra apenas as alterações feitas no painel. Alterações feitas
> direto no banco (por exemplo, pelo SQL Editor) não passam por aqui.

---

## 8. Administradores

Tela: **Acessos** (`/admin/administradores.html`) — só para Administradores.

Permite cadastrar, editar, desativar, reativar e excluir acessos.

- Cada novo acesso tem **nome, e-mail, senha, papel e situação**.
- “Desativar” tira o acesso sem apagar o histórico.
- Não é possível desativar, rebaixar ou excluir a **própria** conta.
- O sistema não permite ficar sem nenhum administrador ativo.
- Todas as operações aqui também exigem a senha do administrador de novo.

---

## 9. O que acontece no site público

| Ação no painel | Efeito no site |
|-----------------|----------------|
| Criar/editar curso | A página do curso passa a mostrar o texto cadastrado. |
| Arquivar curso ou horário | Some do catálogo público assim que a página aberta é atualizada (não precisa republicar o site). |
| Editar horário | O dia, a hora e o professor mudam no catálogo e na página do curso. |
| Editar professor | O nome muda em todos os horários vinculados. |

O site público lê exatamente os mesmos registros que o painel escreve.

---

## 10. Perguntas frequentes

**Esqueci minha senha.**
Peça a outro administrador para redefinir em **Acessos → editar →
senha**. Se não houver outro administrador, o procedimento de recuperação está
em `docs/INSTALACAO.md`.

**Não consigo excluir um curso.**
Ele ainda tem horários. Exclua ou arquive os horários primeiro — a mensagem na
tela diz exatamente isso.

**Não consigo arquivar uma categoria ou um professor.**
Há registros ativos usando esse cadastro. Arquive os cursos (ou horários)
primeiro.

**O curso que criei não aparece no site.**
Verifique se ele está **ativo** e se tem pelo menos um horário ativo. Cursos e
horários arquivados não aparecem.

**O link do curso mudou depois que renomeei.**
Não muda: o identificador é fixo na criação. Se o endereço antigo não abrir,
o curso foi excluído e recriado.

**Apareceu “Você não tem permissão”.**
Seu papel não permite a operação. Peça a um administrador para revisar seu
acesso.

---

## 11. Checklist rápido de segurança

- [ ] Cada pessoa da coordenação tem seu **próprio** acesso (não compartilhar senha)
- [ ] A senha é forte e não é usada em outros serviços
- [ ] A tela é bloqueada quando a pessoa se afasta
- [ ] Todo acesso de quem saiu da equipe foi **desativado**
- [ ] Ao menos dois administradores ativos existem (para Emergency)
