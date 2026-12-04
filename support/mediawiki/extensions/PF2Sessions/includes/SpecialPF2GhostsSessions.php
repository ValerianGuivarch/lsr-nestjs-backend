<?php
class SpecialPF2GhostsSessions extends SpecialPage {
    public function __construct() { parent::__construct( 'PF2GhostsSessions' ); }
    public function execute( $subPage ) {
        $this->setHeaders();
        $out = $this->getOutput();
        $out->setPageTitle( 'La Saison des Fantômes — séances et résumés' );
        $out->addModules( 'ext.pf2sessions' );
        $out->addHTML( '<div id="pf2-sessions" data-table="season-of-ghosts"><p>Chargement des séances…</p></div>' );
    }
}
