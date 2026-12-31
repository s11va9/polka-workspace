import { BuiltinTemplateSchema, type TemplateReference } from "@polka/contracts";
import { validateDocumentJSON } from "@polka/document-model";
const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const h = (text: string) => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });
type Builtin = Extract<TemplateReference, { kind: "builtin" }>;
function makeTemplates(language: Builtin["initialLanguage"]) {
  const local = (ru: string, en: string, zh: string) =>
    language === "en" ? en : language === "zh-CN" ? zh : ru;
  return [
    {
      key: "meeting",
      name: local("Заметки встречи", "Meeting notes", "会议记录"),
      content: {
        type: "doc",
        content: [
          h(local("Встреча", "Meeting", "会议")),
          p(local("Дата и участники", "Date and participants", "日期和参与者")),
          h(local("Повестка", "Agenda", "议程")),
          p(local("Вопросы для обсуждения", "Discussion topics", "讨论议题")),
          h(local("Решения", "Decisions", "决定")),
          p(local("Что решили и почему", "What we decided and why", "决定及原因")),
          h(local("Следующие шаги", "Next steps", "后续行动")),
          {
            type: "taskList",
            content: [
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [
                  p(
                    local(
                      "Действие, ответственный и срок",
                      "Action, owner and due date",
                      "行动、负责人和截止日期",
                    ),
                  ),
                ],
              },
            ],
          },
        ],
      },
    },
    {
      key: "decision",
      name: local("Техническое решение", "Technical decision", "技术决策"),
      content: {
        type: "doc",
        content: [
          h(local("Контекст", "Context", "相关信息")),
          p(local("Проблема и ограничения", "Problem and constraints", "问题与限制")),
          h(local("Варианты", "Options", "选项")),
          p(local("Рассмотренные подходы и компромиссы", "Alternatives and trade-offs", "备选方案与权衡")),
          h(local("Решение", "Decision", "决定")),
          p(local("Выбранный подход и обоснование", "Chosen approach and rationale", "方案与选择理由")),
          h(local("Последствия", "Consequences", "影响")),
          p(
            local(
              "Риски, проверка и дальнейшие действия",
              "Risks, validation and next steps",
              "风险、验证和后续行动",
            ),
          ),
        ],
      },
    },
    {
      key: "brief",
      name: local("Бриф проекта", "Project brief", "项目简报"),
      content: {
        type: "doc",
        content: [
          h(local("Цель", "Goal", "目标")),
          p(
            local(
              "Какой результат нужен и кому",
              "What’s needed and who needs it",
              "需要什么结果，面向哪些人",
            ),
          ),
          h(local("Объём", "Scope", "范围")),
          p(local("Что входит в проект", "What’s included in the project", "项目范围")),
          h(local("Команда и сроки", "Team and timeline", "团队与时间安排")),
          p(
            local(
              "Участники, этапы и ключевые даты",
              "Members, stages and key dates",
              "成员、阶段和关键日期",
            ),
          ),
          h(local("Критерии успеха", "Success criteria", "成功标准")),
          p(local("Как проверим результат", "How we’ll evaluate the result", "如何评估结果")),
        ],
      },
    },
  ].map((item) => {
    const parsed = BuiltinTemplateSchema.parse(item);
    return {
      ...parsed,
      content: validateDocumentJSON(parsed.content as Parameters<typeof validateDocumentJSON>[0]),
    };
  });
}

export const builtinTemplates = makeTemplates("ru");
const localized = { ru: builtinTemplates, en: makeTemplates("en"), "zh-CN": makeTemplates("zh-CN") };

export function builtinTemplate(key: Builtin["key"], language: Builtin["initialLanguage"] = "ru") {
  return localized[language].find((item) => item.key === key)!;
}
