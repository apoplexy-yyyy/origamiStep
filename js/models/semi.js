// せみ（投稿作品、受付番号 mxwog23f-8d98ff92）
// tools/import-submission.js で取り込み。level・各手順の text・finishText は自動で入れた文なので、必要なら直してください
(function (O) {
  (O.models = O.models || []).push({
    "id": "semi",
    "name": "せみ",
    "level": 2,
    "color": "#e05a47",
    "description": "せみの折り方。正方形の折り紙1枚を使い、全9手順で折ります。谷折りだけで折れます。紙が動くアニメーションで、1手ずつ確認できます。",
    "finishText": "せみのできあがり！",
    "startFace": "back",
    "paper": [
      [
        0.5,
        0
      ],
      [
        1,
        0.5
      ],
      [
        0.5,
        1
      ],
      [
        0,
        0.5
      ]
    ],
    "steps": [
      {
        "text": "丸印どうしを合わせて、谷折りにします。",
        "type": "fold",
        "folds": [
          {
            "kind": "valley",
            "line": [
              [
                0,
                0.5
              ],
              [
                1,
                0.5
              ]
            ],
            "move": [
              0.5,
              1
            ]
          }
        ]
      },
      {
        "text": "丸印どうしを合わせて、谷折りにします。",
        "type": "fold",
        "folds": [
          {
            "kind": "valley",
            "line": [
              [
                0.25,
                0.25
              ],
              [
                0.5,
                0.5
              ]
            ],
            "move": [
              0,
              0.5
            ]
          },
          {
            "kind": "valley",
            "line": [
              [
                0.75,
                0.25
              ],
              [
                0.5,
                0.5
              ]
            ],
            "move": [
              1,
              0.5
            ]
          }
        ]
      },
      {
        "text": "図の線で谷折りにします。",
        "type": "fold",
        "folds": [
          {
            "kind": "valley",
            "line": [
              [
                0.25,
                0.25
              ],
              [
                0.6875,
                0.3125
              ]
            ],
            "move": [
              0.4375,
              0.0625
            ],
            "pick": [
              0,
              1
            ]
          },
          {
            "kind": "valley",
            "line": [
              [
                0.75,
                0.25
              ],
              [
                0.3125,
                0.3125
              ]
            ],
            "move": [
              0.5625,
              0.0625
            ],
            "pick": [
              0,
              1
            ]
          }
        ]
      },
      {
        "text": "図の線で谷折りにします。",
        "type": "fold",
        "folds": [
          {
            "kind": "valley",
            "line": [
              [
                0.3125,
                0.1875
              ],
              [
                0.6875,
                0.1875
              ]
            ],
            "move": [
              0.5,
              0
            ],
            "pick": [
              0
            ]
          }
        ]
      },
      {
        "text": "図の線で谷折りにします。",
        "type": "fold",
        "folds": [
          {
            "kind": "valley",
            "line": [
              [
                1,
                0.169643
              ],
              [
                0,
                0.169643
              ]
            ],
            "move": [
              0.5,
              0
            ]
          }
        ]
      },
      {
        "text": "紙をうら返しました。図の線で谷折りにします。",
        "type": "fold",
        "folds": [
          {
            "kind": "valley",
            "line": [
              [
                0.415179,
                0.169643
              ],
              [
                0.335,
                0.405
              ]
            ],
            "move": [
              0.25,
              0.25
            ]
          }
        ],
        "flipBefore": true
      },
      {
        "text": "丸印どうしを合わせて、谷折りにします。",
        "type": "fold",
        "folds": [
          {
            "kind": "valley",
            "line": [
              [
                0.781212,
                0.766531
              ],
              [
                0.465736,
                -0.182403
              ]
            ],
            "move": [
              0.75,
              0.25
            ]
          }
        ]
      },
      {
        "text": "うら返します。",
        "type": "flip"
      },
      {
        "text": "顔などを描きます。",
        "type": "decorate",
        "marks": [
          {
            "type": "dot",
            "r": 0.012,
            "at": [
              0.438635,
              0.1875
            ]
          },
          {
            "type": "dot",
            "r": 0.012,
            "at": [
              0.559176,
              0.1875
            ]
          }
        ]
      }
    ]
  });
})(window.Origami = window.Origami || {});

// 合わせる所の目印（tools/add-marks.js で自動。[手順, 折り, もと, 先]、番号は 0 から）
(function (O) {
  const m = O.models.find((x) => x.id === 'semi');
  [
    [0,0,[0.5,1],[0.5,0]],
    [1,0,[0,0.5],[0.5,0]],
    [1,1,[1,0.5],[0.5,0]],
    [6,0,[0.75,0.25],[0.496947864851,0.334127656521]],
  ].forEach(([i, k, from, to]) => {
    const s = m.steps[i] = Object.assign({}, m.steps[i]);
    if (s.folds) s.folds = s.folds.map((f, j) => (j === k ? Object.assign({}, f, { align: { from, to } }) : f));
    else s.align = [{ from, to }];
  });
})(window.Origami);
