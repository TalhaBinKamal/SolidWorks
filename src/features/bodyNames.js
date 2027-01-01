// Names of bodies in lists and reports. A component reads Bolt<2>.
export const componentName = (f) => (f.part ? f.part.name + "<" + f.part.n + ">" : f.name);
// The component and the body in it, as the tree shows them.
export const bodyLabel = (f) => (f.part ? componentName(f) + " · " : "") + f.name;
