const { adapt } = require('./_wrap');
const { handler } = require('../netlify/functions/fundamentals');
module.exports = adapt(handler);
