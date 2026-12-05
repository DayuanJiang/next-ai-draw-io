import type { DiagramType } from "./types.ts"

/**
 * A flowchart the user wrote as Mermaid code. Without a guide a model draws
 * most of it and leaves the rest out: of 1,312 connections in 80 flowcharts
 * that users of the demo sent in a week, 156 were missing, and where the
 * source was long several nodes were put into one box. The guide is read
 * only for such a request, so it costs other requests nothing.
 */
const SOURCE = `flowchart TD
    A[Order received] --> B{In stock?}
    B -->|Yes| C[Pack]
    B -->|No| D[Back-order]
    subgraph SHIP[Shipping]
        C --> E[Ship]
    end
    D -.-> A`

const EXAMPLE = `<mxStyle name="dotted" value="dashed=1;exitX=1;exitY=0.5;entryX=1;entryY=0.5;"/>
<mxCell id="2" value="Order received" style="rounded=0;" x="220" y="40" w="160" h="60"/>
<mxCell id="3" value="In stock?" style="rhombus;" x="220" y="150" w="160" h="80"/>
<mxCell id="4" value="Shipping" style="swimlane;startSize=30;" x="40" y="290" w="240" h="230"/>
<mxCell id="5" value="Pack" style="rounded=0;" parent="4" x="40" y="50" w="160" h="60"/>
<mxCell id="6" value="Ship" style="rounded=0;" parent="4" x="40" y="150" w="160" h="60"/>
<mxCell id="7" value="Back-order" style="rounded=0;" x="380" y="340" w="160" h="60"/>
<mxCell id="8" source="2" target="3"/>
<mxCell id="9" value="Yes" source="3" target="5"/>
<mxCell id="10" value="No" source="3" target="7"/>
<mxCell id="11" source="5" target="6"/>
<mxCell id="12" style="dotted;" source="7" target="2"/>`

export const mermaid: DiagramType = {
    name: "mermaid",
    when: "a flowchart the user wrote as Mermaid code (it starts with flowchart or graph)",
    example: EXAMPLE,
    guide: (draw, edit) => `# A flowchart written as Mermaid code

The source is the diagram: every node and every connection in it has to be on the canvas.

Example. This source

${SOURCE}

is drawn as

${EXAMPLE}

- One shape for every node of the source, with its text as written (a <br/> in it is a line break). Never put several nodes into one shape, and never leave nodes out because there are many.
- One edge for every connection of the source, from its start node to its end node, with the text the source gives it. A chain A --> B --> C is two connections, and A & B --> C is two as well. A dotted connection (-.->) is a dashed edge, one without a head (---) has no arrow, and <--> has an arrow at both ends.
- A subgraph is a container with the subgraph's title, and its nodes are its children.
- The ids are yours, numbered as always: the names in the source (A, B) are not ids.
- Shapes, colours and positions follow the general rules. What the user asks for in words comes first.
- Before the call, go through the source line by line: is every node a shape, and is every connection an edge with both ends on its shapes?

This guide is for drawing the source. A later request changes the canvas as it is then, with ${edit} or a new drawing, and what the user changed by hand stays.

Now call ${draw}. Write no text before the call.`,
}
