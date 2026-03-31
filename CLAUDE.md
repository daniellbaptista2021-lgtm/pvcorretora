# CLAUDE.md - PV Corretora

Este arquivo fornece orientações para assistentes de IA (como Claude) trabalharem eficientemente neste repositório.

## Visão Geral do Projeto

**Nome**: PV Corretora
**Repositório**: daniellbaptista2021-lgtm/pvcorretora
**Status**: Projeto em fase inicial

### Descrição
[A ser preenchido: Descrição do projeto, objetivos e propósito]

### Stack Tecnológica
[A ser preenchido: Linguagens, frameworks, banco de dados, infraestrutura]

## Estrutura do Repositório

```
pvcorretora/
├── [A ser definido conforme o projeto se desenvolve]
```

### Diretórios Principais
[A ser preenchido quando a estrutura for definida]

## Convenções de Desenvolvimento

### Estilo de Código
- **Idioma**: Código em inglês, comentários e documentação podem ser em português
- **Formatação**: [A definir - ex: Prettier, ESLint, Black, etc]
- **Naming Conventions**:
  - Variáveis e funções: camelCase ou snake_case (definir conforme stack)
  - Classes: PascalCase
  - Constantes: UPPER_SNAKE_CASE
  - Arquivos: [A definir conforme stack]

### Git Workflow

#### Branches
- **main/master**: Branch de produção (protegida)
- **develop**: Branch de desenvolvimento (se aplicável)
- **feature/***: Branches de features
- **bugfix/***: Branches de correção de bugs
- **hotfix/***: Branches de correção urgente
- **claude/***: Branches criadas por Claude AI

#### Commits
- Usar mensagens claras e descritivas
- Formato sugerido: `tipo: descrição curta`
  - `feat:` - Nova funcionalidade
  - `fix:` - Correção de bug
  - `docs:` - Documentação
  - `style:` - Formatação
  - `refactor:` - Refatoração
  - `test:` - Testes
  - `chore:` - Tarefas gerais

#### Pull Requests
- Incluir descrição clara do que foi alterado
- Referenciar issues relacionadas
- Aguardar code review antes do merge
- Manter PRs focados e com escopo bem definido

### Segurança

#### Práticas Obrigatórias
- **NUNCA** commitar credenciais, chaves de API ou senhas
- Usar variáveis de ambiente para configurações sensíveis
- Adicionar arquivos sensíveis ao `.gitignore`
- Validar inputs do usuário para prevenir:
  - SQL Injection
  - XSS (Cross-Site Scripting)
  - Command Injection
  - Path Traversal
- Seguir princípios OWASP Top 10

#### Arquivos a Ignorar
```
.env
.env.local
.env.production
*.key
*.pem
credentials.json
secrets.json
config/local.js
```

## Diretrizes para IA

### Ao Trabalhar com Código

1. **Ler antes de modificar**: Sempre leia o código existente antes de propor mudanças
2. **Mudanças focadas**: Não adicione features ou refatorações não solicitadas
3. **Segurança primeiro**: Priorize código seguro e correto
4. **Simplicidade**: Prefira soluções simples e diretas
5. **Contexto**: Considere o impacto das mudanças em outras partes do sistema

### Ao Criar Commits

1. Usar o branch correto (geralmente `claude/*`)
2. Incluir mensagens de commit descritivas
3. Adicionar link da sessão Claude no commit
4. Não usar `--no-verify` ou pular hooks sem autorização
5. Preferir novos commits em vez de `--amend`

### Ao Fazer Push

1. Sempre usar: `git push -u origin <branch-name>`
2. Branch deve começar com `claude/` e terminar com session ID
3. Retry com backoff exponencial em caso de erros de rede (2s, 4s, 8s, 16s)
4. Nunca fazer force push para main/master

### Testes e Validação

1. Executar testes antes de commit (se existirem)
2. Verificar que o código compila/executa
3. Validar alterações manualmente quando apropriado
4. Reportar falhas de teste ao usuário

### Comunicação

1. Ser conciso e direto
2. Usar português para comunicação com o usuário
3. Reportar problemas e bloqueios claramente
4. Pedir confirmação para ações destrutivas ou arriscadas

## Comandos Úteis

### Setup Inicial
```bash
# [A ser preenchido com comandos de instalação]
# Ex: npm install, pip install -r requirements.txt, etc
```

### Desenvolvimento
```bash
# [A ser preenchido com comandos de desenvolvimento]
# Ex: npm run dev, python manage.py runserver, etc
```

### Testes
```bash
# [A ser preenchido com comandos de teste]
# Ex: npm test, pytest, etc
```

### Build e Deploy
```bash
# [A ser preenchido com comandos de build/deploy]
# Ex: npm run build, docker build, etc
```

## Padrões e Best Practices

### Arquitetura
[A ser preenchido: Padrões arquiteturais utilizados - MVC, Clean Architecture, etc]

### Gerenciamento de Estado
[A ser preenchido: Como o estado é gerenciado na aplicação]

### API e Integrações
[A ser preenchido: Padrões de API, autenticação, rate limiting, etc]

### Banco de Dados
[A ser preenchido: Schema, migrations, ORM utilizado, etc]

### Tratamento de Erros
[A ser preenchido: Como erros devem ser tratados e logados]

### Logging
[A ser preenchido: Níveis de log, onde logs são armazenados, etc]

### Performance
[A ser preenchido: Considerações de performance, caching, otimizações]

## Recursos Externos

### Documentação
[A ser preenchido: Links para documentação relevante]

### Ambientes
- **Desenvolvimento**: [URL/configuração]
- **Staging**: [URL/configuração]
- **Produção**: [URL/configuração]

### Ferramentas
[A ser preenchido: CI/CD, monitoring, error tracking, etc]

## Troubleshooting

### Problemas Comuns
[A ser preenchido conforme problemas são identificados]

### Logs e Debugging
[A ser preenchido: Como acessar logs e fazer debug]

## Contatos e Recursos

### Time
[A ser preenchido: Membros do time e responsabilidades]

### Documentação Adicional
- README.md - [A criar quando aplicável]
- CONTRIBUTING.md - [A criar quando aplicável]
- API Documentation - [A criar quando aplicável]

---

**Última Atualização**: 2026-03-31
**Versão**: 1.0.0 (Template Inicial)

**Nota**: Este documento deve ser atualizado conforme o projeto evolui. Mantenha-o sincronizado com o estado atual do repositório.
