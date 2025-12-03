const cds = require('@sap/cds');

// Hook into the bootstrap process
cds.on('bootstrap', (app) => {
    
    // Override the default Index route
    app.get('/', (req, res) => {
        // Redirect immediately to your custom Login Page
        return res.redirect('/simple-ui/index.html');
    });

});

// Delegate to the default CAP server setup
module.exports = cds.server;