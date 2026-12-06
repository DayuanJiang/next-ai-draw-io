import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { SessionMenu } from "@/components/chat/session-menu"
import { DictionaryProvider } from "@/hooks/use-dictionary"
import type { Dictionary } from "@/lib/i18n/dictionaries"
import en from "@/lib/i18n/dictionaries/en.json"

afterEach(cleanup)

const engine = vi.hoisted(() => ({ current: {} as any }))
vi.mock("@/components/chat/chat-engine", () => ({
    useChatEngine: () => engine.current,
}))
const diagram = vi.hoisted(() => ({ chartXML: "" }))
vi.mock("@/contexts/diagram-context", () => ({
    useDiagram: () => diagram,
}))
vi.mock("next/navigation", () => ({ useParams: () => ({ lang: "en" }) }))

const REAL_XML =
    '<mxfile><diagram><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
    '<mxCell id="2" value="A" vertex="1" parent="1"><mxGeometry as="geometry"/></mxCell>' +
    "</root></mxGraphModel></diagram></mxfile>"

function open(chartXML: string, isBusy = false) {
    diagram.chartXML = chartXML
    engine.current = {
        isBusy,
        sessions: [],
        currentTitle: null,
        newChat: vi.fn(),
        newChatKeepingDiagram: vi.fn(),
    }
    render(
        <DictionaryProvider dictionary={en as Dictionary}>
            <SessionMenu onOpenFile={() => {}}>
                <button type="button">menu</button>
            </SessionMenu>
        </DictionaryProvider>,
    )
    fireEvent.click(screen.getByText("menu"))
}

describe("SessionMenu new chat keeping the diagram", () => {
    it("starts a chat on the diagram, not a blank one", () => {
        open(REAL_XML)
        fireEvent.click(screen.getByTestId("new-chat-keep-diagram"))
        expect(engine.current.newChatKeepingDiagram).toHaveBeenCalledTimes(1)
        expect(engine.current.newChat).not.toHaveBeenCalled()
    })

    it("is disabled with nothing on the canvas", () => {
        open("")
        expect(screen.getByTestId("new-chat-keep-diagram")).toHaveProperty(
            "disabled",
            true,
        )
    })

    it("is disabled while an answer is coming", () => {
        open(REAL_XML, true)
        expect(screen.getByTestId("new-chat-keep-diagram")).toHaveProperty(
            "disabled",
            true,
        )
    })
})
