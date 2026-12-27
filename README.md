# Droper Fix

Extensão de navegador que mostra primeiro os anúncios mais recentes da [Droper](https://droper.app) e acrescenta filtros por data, preço e Estado. Gratuita e de código aberto. Desenvolvida por **La.BUILD**.

![Busca da Droper com os anúncios agrupados em "Anunciados hoje" e a barra de filtros da extensão](docs/screenshots/01-recentes.png)

*Os anúncios das imagens são fictícios.*

## Por que existe

Nasceu da vontade de ver os lançamentos e os produtos mais recentes de outros usuários.

## O que ela faz

- **Data do anúncio:** mais recentes ou mais antigos, em grupos como "Anunciados hoje" e "Anunciados ontem".
- **Preço:** menor ou maior. Junto com a data, ordena dentro de cada grupo.
- **Período:** só anúncios dos últimos 7, 30 ou 90 dias, escolhido no painel da extensão.
- **Estado do vendedor:** aparece ao lado do preço quando você para o mouse sobre um anúncio.
- **Filtro de Estado:** opcional, ligado no painel. Funciona em buscas com até 500 anúncios.
- **Condição:** "Novo" e "Usado" continuam visíveis depois de escolher um deles.
- **Outra aba:** clique do meio ou Ctrl + clique abre o anúncio em outra aba.

Os filtros do próprio site continuam valendo.

## Instalação

Funciona no Chrome, Edge, Brave e Opera atualizados. Não está nas lojas de extensões: a instalação é manual.

1. Nesta página, clique em **Code → Download ZIP** e extraia em uma pasta que você não vá apagar.
2. Abra `chrome://extensions` (no Edge, `edge://extensions`) e ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** (no Edge, **Carregar sem pacote**) e escolha a pasta `extensao`.
4. Recarregue as abas que já estavam abertas.

**Atualizar:** substitua os arquivos da pasta e clique em recarregar na página de extensões.

## Uso

Faça uma busca no site e abra a aba **Anúncios**: a barra aparece acima dos produtos. Cada filtro ligado vira uma etiqueta; clique nela para tirar só aquele, ou em **Limpar filtros** para tirar todos.

O Estado não vem na busca da Droper, então a extensão consulta um anúncio por vez, até 200 por clique em **Verificar mais**. Se o site recusar uma consulta, ela para por 30 minutos.

| | |
| --- | --- |
| ![Menu com os Estados](docs/screenshots/02-estado.png) | ![Filtros de Estado, data e preço ligados juntos](docs/screenshots/03-filtros.png) |

<img src="docs/screenshots/04-painel.png" width="280" alt="Painel da extensão com liga e desliga, período e filtro de Estado">

## Privacidade

Não pede login, não coleta dados e não tem servidor próprio. Suas preferências e os Estados já consultados ficam no navegador. A extensão só roda em `droper.app` e só fala com o serviço de busca que o próprio site usa.

## Limitações

- Depende da busca interna da Droper: se ela mudar, a extensão pode parar de funcionar.
- Uma lista muito grande (mais de 30 mil anúncios) é cortada, com aviso na barra.

## In English

Droper Fix is a browser extension for [Droper](https://droper.app), a Brazilian marketplace. It sorts listings by date and price and filters them by the seller's state. The interface is in Portuguese.

## Contribuir

Problemas e ideias são bem-vindos nas issues. Não inclua dados pessoais nem conteúdo de outras pessoas em textos e capturas. Contribuições são aceitas sob a mesma licença.

## Licença

Copyright © 2026 La.BUILD. Software livre sob a [GNU GPL v3.0 apenas](LICENSE) (`GPL-3.0-only`), sem qualquer garantia. Projeto independente, sem vínculo com a Droper.
