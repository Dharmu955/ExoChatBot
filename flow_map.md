# EXO Magic Box flow map

Solid arrows were seen in screenshots or saved transcripts. Dashed arrows are **not yet verified**.


flowchart TD
  A["Send Hi"] --> M{"Main menu<br/>View Options"}

  M --> B["Exo Recipe Magic Box"]
  B --> B1["Asks: Which recipe would you like to explore?"]
  B1 -->|"dish request"| B2["5 numbered AI recipe ideas"]
  B2 -->|"reply with a number"| B3["Full recipe: serves, ingredients, time"]
  B1 -.->|"language notice, reply 0"| L
  B2 -.->|"observed once, to reproduce"| M
  B3 -.-> B4["Follow-up or back to menu"]

  M -.-> C["EXO Recipe Bank"]
  C -.-> C1["Search saved recipes"]
  C1 -.-> C2["Results or no results"]

  M -.-> D["Submit your Recipe"]
  D -.-> D1["Step-by-step prompts"]
  D -.-> D2{"Unfinished draft:<br/>Continue or Discard"}

  M -.-> E["Know more Exo Bio Enzyme"]
  E -.-> E1["Product information"]

  M --> F["Help"]
  F --> H{"Help topics<br/>View Options"}
  H -.-> H1["What can this bot do?"]
  H -.-> H2["How Magic Box works"]
  H -.-> H3["How Recipe Bank works"]
  H -.-> H4["How to submit a recipe"]
  H -.-> H5["Disclaimer"]
  H -.-> H6["Support"]
  H -->|"Change language"| L{"Language list"}
  L -.->|"select a language"| B1
  L -.->|"Main Menu"| M
  L -.->|"Back to Help Menu"| F
```

## Verified details

| State | What was seen |
|---|---|
| Main menu options | Exo Recipe Magic Box, Exo Recipe Bank, Submit your Recipe, Know more Exo Bio Enzyme, Help (the brief lists only four) |
| Menu type | WhatsApp list: View Options, pick one, send |
| Help topics | What can this bot do?, Exo Recipe Magic Box, EXO Recipe Bank, Submit your Recipe, Change language, Disclaimer, Support |
| Languages | English (default), Hindi, Bengali, Malayalam, Tamil, Kannada, Telugu, Marathi |
| Language list extras | Main Menu, Back to Help Menu |
| Language notice | You’re currently getting recipes in English. To change the language, reply `0`. |

