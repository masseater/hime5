use tsrs_ast::{Kind, Node, SourceFile};
use tsrs_core::P;

pub struct Candidate {
    pub node: P<Node>,
    pub index: usize,
    pub end: usize,
}

#[derive(Default)]
pub struct Nodes {
    pub taggable: Vec<P<Node>>,
    pub literals: Vec<P<Node>>,
    pub arrays: Vec<P<Node>>,
    pub flow_sources: Vec<P<Node>>,
    pub shapes: Vec<P<Node>>,
    pub variables: Vec<P<Node>>,
    pub candidates: Vec<Candidate>,
}

const fn is_taggable(kind: Kind) -> bool {
    matches!(
        kind,
        Kind::VariableDeclaration
            | Kind::FunctionDeclaration
            | Kind::ClassDeclaration
            | Kind::InterfaceDeclaration
            | Kind::TypeAliasDeclaration
            | Kind::EnumDeclaration
            | Kind::EnumMember
            | Kind::Constructor
            | Kind::GetAccessor
            | Kind::SetAccessor
            | Kind::MethodDeclaration
            | Kind::MethodSignature
            | Kind::PropertySignature
            | Kind::PropertyAssignment
            | Kind::PropertyDeclaration
    )
}

struct Collector {
    nodes: Nodes,
    count: usize,
}

fn passes_an_object(call: P<Node>) -> bool {
    call.arguments()
        .iter()
        .any(|argument| argument.kind() == Kind::ObjectLiteralExpression)
}

impl Collector {
    fn record(&mut self, node: P<Node>) -> Option<usize> {
        let kind = node.kind();
        let nodes = &mut self.nodes;
        if is_taggable(kind) {
            nodes.taggable.push(node);
        }
        match kind {
            Kind::StringLiteral
            | Kind::NoSubstitutionTemplateLiteral
            | Kind::NumericLiteral
            | Kind::PrefixUnaryExpression => {
                nodes.literals.push(node);
            }
            Kind::Identifier | Kind::PropertyAccessExpression | Kind::ElementAccessExpression => {
                nodes.flow_sources.push(node);
            }
            Kind::VariableDeclaration => nodes.variables.push(node),
            Kind::InterfaceDeclaration | Kind::TypeAliasDeclaration => nodes.shapes.push(node),
            Kind::CallExpression if passes_an_object(node) => nodes.shapes.push(node),
            Kind::ArrayLiteralExpression => nodes.arrays.push(node),
            _ => {}
        }
        matches!(
            kind,
            Kind::UnionType
                | Kind::TupleType
                | Kind::EnumDeclaration
                | Kind::ArrayLiteralExpression
                | Kind::ObjectLiteralExpression
                | Kind::CallExpression
        )
        .then(|| {
            nodes.candidates.push(Candidate {
                node,
                index: self.count,
                end: self.count,
            });
            nodes.candidates.len() - 1
        })
    }

    fn visit(&mut self, node: P<Node>) {
        self.count += 1;
        let candidate = self.record(node);
        node.for_each_child_static(&mut |child| {
            self.visit(child);
            false
        });
        if let Some(candidate) = candidate {
            self.nodes.candidates[candidate].end = self.count;
        }
    }
}

pub fn nodes_in(file: P<SourceFile>) -> Nodes {
    let mut collector = Collector {
        nodes: Nodes::default(),
        count: 0,
    };
    file.as_node().for_each_child_static(&mut |child| {
        collector.visit(child);
        false
    });
    collector.nodes
}

pub fn walk<F: FnMut(P<Node>)>(node: P<Node>, visit: &mut F) {
    node.for_each_child_static(&mut |child| {
        visit(child);
        walk(child, visit);
        false
    });
}

pub fn walk_from<F: FnMut(P<Node>)>(root: P<Node>, visit: &mut F) {
    visit(root);
    walk(root, visit);
}

pub fn names_its_receiver(annotation: P<Node>) -> bool {
    let mut is_named = false;
    walk_from(annotation, &mut |node| {
        is_named |= node.kind() == Kind::ThisType;
    });
    is_named
}
